// Jenkins 플러그인 classpath가 있는 Groovy에서 실행한다. 메시지는 실제 발송하지 않는다.
def source = binding.hasVariable('jenkinsfileSource') ? binding.getVariable('jenkinsfileSource') : new File(args[0]).getText('UTF-8')
def pipelineScript = new GroovyShell(this.class.classLoader).parse(source)
def base = [branch: 'develop', result: 'SUCCESS', phase: 'deploy', verified: true,
    revision: '0123456789abcdef0123456789abcdef01234567', buildNumber: '7', buildUrl: 'https://jenkins.example/job/7/']
def payload = pipelineScript.buildMattermostPayload(base)
assert payload.color == 'good' && payload.text.contains('개발') && payload.text.contains('배포 성공')
assert payload.message.contains('0123456789ab') && payload.message.contains(':28443')
assert pipelineScript.buildMattermostPayload(base + [branch: 'master']).message.contains(':18443')
assert pipelineScript.buildMattermostPayload(base + [branch: 'master']).text.contains('운영')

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
}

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
println '알림 검증 통과: 개발·운영 성공, 실패·중단·미확인 7개 상태, 전송 실패 시 기존 결과 보존 2개'
