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
println '알림 검증 통과: 개발·운영 성공, 실패·중단·미확인 7개 상태, 커밋 제목·본문·특수문자·조회 실패·중단·전달, 전송 실패 시 기존 결과 보존 2개'
