// Jenkins 플러그인 classpath가 있는 Groovy에서 실행한다. 메시지는 실제 발송하지 않는다.
def source = binding.hasVariable('jenkinsfileSource') ? binding.getVariable('jenkinsfileSource') : new File(args[0]).getText('UTF-8')
def pipelineScript = new GroovyShell(this.class.classLoader).parse(source)
def base = [branch: 'develop', result: 'SUCCESS', phase: 'deploy', verified: true,
    attribution: '변경 작성자: dhs82\n병합 계정: jobis-jenkins-status\n배포 MR: !42',
    commitMessage: 'feat(api): 경험 저장 기능 추가\n\n경험 등록과 조회 API 연결\n\nRefs: S15P31B103-123',
    revision: '0123456789abcdef0123456789abcdef01234567', buildNumber: '7', buildUrl: 'https://jenkins.example/job/7/']
def payload = pipelineScript.buildMattermostPayload(base)
assert payload.color == 'good' && payload.text.contains('개발') && payload.text.contains('배포 성공')
assert payload.text.contains(base.attribution)
assert pipelineScript.buildMattermostPayload(base + [desktopRequired: true, desktopPublished: false, result: 'FAILURE']).text.contains('데스크톱 앱 게시 미완료')
assert pipelineScript.buildMattermostPayload(base + [desktopRequired: true, desktopPublished: true]).text.contains('배포 성공')
assert pipelineScript.buildMattermostPayload(base + [verified: false, result: 'FAILURE', phase: 'desktop-build']).text.contains('검사·빌드 실패')
// develop은 배포 직후 먼저 알리고, 배포 뒤 검사 실패는 다시 알린다(ADR-0166).
def pending = pipelineScript.buildMattermostPayload(base + [desktopRequired: true, desktopPublished: false, postDeploy: 'pending'])
assert pending.color == 'good' && pending.text.contains('배포 성공') && pending.text.contains('진행 중')
assert !pending.text.contains('게시 미완료')
def verifyFailed = pipelineScript.buildMattermostPayload(base + [result: 'FAILURE', phase: 'post-deploy', desktopRequired: true, desktopPublished: true, postDeploy: 'verify-failed'])
assert verifyFailed.color == 'danger' && verifyFailed.text.contains('배포 뒤 검사 실패')
assert pipelineScript.buildMattermostPayload(base + [result: 'FAILURE', phase: 'post-deploy', desktopRequired: true, desktopPublished: false, postDeploy: 'desktop-failed']).text.contains('데스크톱 앱 게시 미완료')
assert pipelineScript.buildMattermostPayload(base + [attribution: '']).text.contains('변경 작성자: 확인 불가')
assert payload.message.contains('0123456789ab') && payload.message.contains(':28443')
assert payload.message.startsWith('커밋 메시지:\n\n    feat(api): 경험 저장 기능 추가')
assert payload.message.contains('    경험 등록과 조회 API 연결\n    \n    Refs: S15P31B103-123')
assert pipelineScript.buildMattermostPayload(base + [branch: 'master']).message.contains(':18443')
assert pipelineScript.buildMattermostPayload(base + [branch: 'master']).text.contains('운영')
assert pipelineScript.buildMattermostPayload(base + [branch: 'master']).message.contains('경험 저장 기능 추가')

[null, '', ' \n '].each { missing ->
    assert pipelineScript.buildMattermostPayload(base + [commitMessage: missing]).message.contains('    확인 불가')
}
def literalMessage = 'fix(infra): "알림" 수정\r\n\r\n@channel ``` **내용** $(echo test)'
assert pipelineScript.buildMattermostPayload(base + [commitMessage: literalMessage]).message.contains(
    '    fix(infra): "알림" 수정\n    \n    @channel ``` **내용** $(echo test)')

pipelineScript.binding = new Binding([
    sh: { Map options ->
        assert options.script == 'git log -1 --format=%B "$REVISION"'
        assert options.returnStdout && options.encoding == 'UTF-8'
        return base.commitMessage + '\n'
    }
])
assert pipelineScript.readDeploymentCommitMessage() == base.commitMessage

pipelineScript.binding = new Binding([
    string: { Map values ->
        assert values.credentialsId == 'gitlab-api' && values.variable == 'GITLAB_API_TOKEN'
        return values
    },
    withCredentials: { List ignored, Closure action -> action() },
    sh: { Map options ->
        assert options.script == 'python3 infra/jenkins/notification_authors.py "$REVISION" "$BRANCH_NAME"'
        assert options.returnStdout && options.encoding == 'UTF-8'
        return base.attribution + '\n'
    }
])
assert pipelineScript.readDeploymentAttribution() == base.attribution

def attributionWarnings = []
pipelineScript.binding = new Binding([
    string: { Map values -> values },
    withCredentials: { List ignored, Closure action -> throw new IOException('시험용 인증정보 조회 실패') },
    echo: { String message -> attributionWarnings << message }
])
assert pipelineScript.readDeploymentAttribution() == ''
assert attributionWarnings.size() == 1

def readWarnings = []
pipelineScript.binding = new Binding([
    sh: { Map ignored -> throw new IOException('시험용 조회 실패') },
    echo: { String message -> readWarnings << message }
])
assert pipelineScript.readDeploymentCommitMessage() == ''
assert readWarnings.size() == 1 && readWarnings[0].contains('기존 CI/CD를 계속')

def interruption = new org.jenkinsci.plugins.workflow.steps.FlowInterruptedException(hudson.model.Result.ABORTED)
pipelineScript.binding = new Binding([sh: { Map ignored -> throw interruption }])
try {
    pipelineScript.readDeploymentCommitMessage()
    assert false: '사용자 중단을 삼키면 안 됩니다.'
} catch (org.jenkinsci.plugins.workflow.steps.FlowInterruptedException actual) {
    assert actual.is(interruption)
}
pipelineScript.binding = new Binding([
    string: { Map values -> values },
    withCredentials: { List ignored, Closure action -> throw interruption }
])
try {
    pipelineScript.readDeploymentAttribution()
    assert false: '작성자 조회 중 사용자 중단을 삼키면 안 됩니다.'
} catch (org.jenkinsci.plugins.workflow.steps.FlowInterruptedException actual) {
    assert actual.is(interruption)
}

def cases = [
    [[result: 'FAILURE', phase: 'verify', verified: false], '검사·빌드 실패 · 배포 미실행'],
    [[result: 'FAILURE', phase: 'checkout', verified: false, revision: null], '소스 준비 실패 · 배포 미실행'],
    [[result: 'FAILURE', verified: false], '백업·배포 실패 · 복원 결과는 로그 확인'],
    [[result: 'ABORTED', verified: false], '백업·배포 중단 · 서버 상태 확인 필요'],
    [[result: 'ABORTED', phase: 'verify', verified: false], '파이프라인 중단 · 배포 미실행'],
    [[verified: false], '배포 완료 미확인'],
    [[result: 'UNSTABLE'], '배포 상태 확인 통과 · 파이프라인 UNSTABLE']
]
cases.each { sample ->
    def actual = pipelineScript.buildMattermostPayload(base + sample[0])
    assert actual.text.contains(sample[1])
    assert actual.color != 'good'
    assert actual.message.contains('경험 저장 기능 추가')
}

def sentPayloads = []
pipelineScript.binding = new Binding([
    env: [BRANCH_NAME: 'develop', PIPELINE_PHASE: 'deploy', DEPLOY_VERIFIED: 'true',
        REVISION: base.revision, BUILD_NUMBER: '7', BUILD_URL: base.buildUrl],
    currentBuild: [currentResult: 'SUCCESS'],
    string: { Map values -> values },
    withCredentials: { List ignored, Closure action -> action() },
    mattermostSend: { Map values -> sentPayloads << values }
])
pipelineScript.notifyDeploymentResult(base.commitMessage, base.attribution)
assert sentPayloads.size() == 1 && sentPayloads[0].message == payload.message
assert sentPayloads[0].text == payload.text

['SUCCESS', 'FAILURE'].each { original ->
    def messages = []
    def runState = [currentResult: original]
    pipelineScript.binding = new Binding([
        env: [BRANCH_NAME: 'develop', PIPELINE_PHASE: 'deploy', DEPLOY_VERIFIED: 'true', BUILD_NUMBER: '7', BUILD_URL: base.buildUrl],
        currentBuild: runState,
        string: { Map values -> values },
        withCredentials: { List ignored, Closure action -> action() },
        mattermostSend: { Map ignored -> throw new IOException('시험용 전송 실패') },
        echo: { String message -> messages << message }
    ])
    pipelineScript.notifyDeploymentResult()
    assert runState.currentResult == original
    assert messages.size() == 1 && messages[0].contains('원래 CI/CD 결과는 유지')
}

// 배포 뒤 작업(ADR-0166): 실제 병렬 실행 대신 지정한 순서로 가지를 실행해 결과 분기를 확인한다.
def otherRevision = 'fedcba9876543210fedcba9876543210fedcba98'

def classifyRun = { baseline, branch, answer, force = false ->
    def environment = [BRANCH_NAME: branch, REVISION: otherRevision]
    def commands = []
    pipelineScript.binding = new Binding([
        env: environment, params: [FORCE_DEPLOY: force], echo: { String ignored -> },
        sh: { Map command ->
            commands << command.script
            if (answer instanceof Exception) throw answer
            return command.script.contains('verification_state.py read') ? baseline : answer
        }
    ])
    pipelineScript.classifyDocumentationChange()
    return [env: environment, commands: commands]
}
assert classifyRun(base.revision, 'develop', 'skip\n').env.DOCS_ONLY == 'true'
assert classifyRun(base.revision, 'develop', 'run\n').env.DOCS_ONLY == 'false'
assert classifyRun('', 'develop', 'skip').env.DOCS_ONLY == 'false'
assert classifyRun('corrupt', 'develop', 'skip').env.DOCS_ONLY == 'false'
assert classifyRun(base.revision, 'develop', new IOException('조회 실패')).env.DOCS_ONLY == 'false'
assert classifyRun(base.revision, 'master', 'skip').commands.empty
assert classifyRun(base.revision, 'develop', 'skip', true).commands.empty
try {
    classifyRun(base.revision, 'develop', interruption)
    assert false: '사용자 중단을 삼키면 안 됩니다.'
} catch (org.jenkinsci.plugins.workflow.steps.FlowInterruptedException actual) { assert actual.is(interruption) }
def scheduled = [:]
def scheduledEnv = [REVISION: base.revision]
pipelineScript.binding = new Binding([
    env: scheduledEnv, sh: { String ignored -> }, echo: { String ignored -> },
    string: { Map value -> value }, withCredentials: { List ignored, Closure action -> action() },
    build: { Map options -> scheduled.putAll(options) }
])
pipelineScript.schedulePostDeployWork()
assert scheduled.job == 'jobis-post-deploy' && scheduled.wait == false && scheduled.quietPeriod == 15
assert !scheduled.containsKey('parameters') && scheduledEnv.POST_DEPLOY == 'scheduled'

def postDeployRun = { List order, Closure shell, String desktop = 'true' ->
    def log = [commands: [], echoes: []]
    def environment = [BRANCH_NAME: 'develop', DEPLOY_ENV: 'dev', REVISION: base.revision]
    pipelineScript.binding = new Binding([
        env: environment,
        string: { Map values -> values },
        withCredentials: { List ignored, Closure action -> action() },
        echo: { String message -> log.echoes << message },
        sleep: { Map ignored -> },
        archiveArtifacts: { Map ignored -> log.commands << 'archive' },
        error: { String message -> throw new IOException(message) },
        sh: { Object command ->
            def script = command instanceof Map ? command.script : command
            log.commands << script
            if (script.contains('inputs.py required')) return desktop
            return shell(script)
        },
        parallel: { Map branches ->
            assert branches.failFast == true
            def first = null
            order.each { name ->
                try { branches[name]() } catch (Exception failure) { first = first ?: failure }
            }
            if (first) throw first
        }
    ])
    def thrown = null
    try { pipelineScript.runPostDeployWork() } catch (Exception failure) { thrown = failure }
    return [env: environment, log: log, thrown: thrown]
}
def allBranches = ['service-tests', 'desktop-preview', 'newer-commit-watch']

def passed = postDeployRun(allBranches) { script -> script.contains('branch_head.py') ? base.revision : '' }
assert passed.thrown == null && passed.env.POST_DEPLOY == 'passed' && passed.env.DESKTOP_PUBLISHED == 'true'
assert passed.log.commands.findAll { !it.contains('inputs.py required') } == ['bash infra/deploy/ci.sh "$DEPLOY_ENV" verify',
    'bash infra/desktop/prepare.sh "$REVISION"', 'archive', 'bash infra/desktop/publish.sh "$REVISION"']

def testsFailed = postDeployRun(allBranches) { script ->
    if (script.contains('ci.sh')) throw new IOException('시험 실패')
    return ''
}
assert testsFailed.thrown?.message?.contains('배포 뒤 서비스 시험 실패')
assert testsFailed.env.POST_DEPLOY == 'verify-failed' && testsFailed.env.DESKTOP_PUBLISHED == 'true'

def desktopFailed = postDeployRun(allBranches) { script ->
    if (script.contains('prepare.sh')) throw new IOException('앱 생성 실패')
    return ''
}
assert desktopFailed.thrown?.message?.contains('데스크톱 앱 생성·게시 실패')
assert desktopFailed.env.POST_DEPLOY == 'desktop-failed' && desktopFailed.env.DESKTOP_PUBLISHED == null
assert !desktopFailed.log.commands.any { it.contains('publish.sh') }

// 더 새 커밋이 있으면 남은 작업을 멈추고 실패로 처리하지 않는다.
def superseded = postDeployRun(['newer-commit-watch']) { script -> otherRevision }
assert superseded.thrown == null && superseded.env.POST_DEPLOY == 'superseded'
assert superseded.log.commands.findAll { !it.contains('inputs.py required') } == ['python3 infra/jenkins/branch_head.py "$BRANCH_NAME"']

// 같은 커밋이거나 조회가 실패하면 멈추지 않는다. 시험용으로 네 번째 확인에서 작업이 끝난 것으로 만든다.
[base.revision, 'not-a-sha', null].each { answer ->
    def checks = 0
    def waiting = postDeployRun(['newer-commit-watch', 'service-tests', 'desktop-preview']) { script ->
        if (!script.contains('branch_head.py')) return ''
        checks++
        if (checks >= 4) throw interruption
        if (answer == null) throw new IOException('조회 실패')
        return answer
    }
    assert checks == 4 && waiting.thrown?.is(interruption)
    assert waiting.env.POST_DEPLOY == null
}

println '알림 검증 통과: 개발·운영 성공, 실패·중단·미확인 7개 상태, 커밋 제목·본문·특수문자·조회 실패·중단·전달, 전송 실패 시 기존 결과 보존 2개, 배포 뒤 작업 통과·시험 실패·앱 실패·새 커밋 양보·대기 유지'

def reused = postDeployRun(allBranches, { script -> '' }, 'false')
assert reused.thrown == null && reused.env.POST_DEPLOY == 'passed'
assert reused.env.DESKTOP_REQUIRED == 'false' && reused.env.DESKTOP_PUBLISHED == 'true'
assert !reused.log.commands.any { it.contains('prepare.sh') || it.contains('publish.sh') }
