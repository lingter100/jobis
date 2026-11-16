// 알림 문구는 배포 상태 확인 결과와 실패 단계를 기준으로 만든다.
def buildMattermostPayload(Map context) {
    def branch = context.branch ?: '확인 전'
    def production = branch == 'master'
    def target = production ? '운영' : (branch == 'develop' ? '개발' : '대상 미정')
    def result = context.result ?: 'UNKNOWN'
    def phase = context.phase ?: 'checkout'
    def status
    def color = result == 'FAILURE' ? 'danger' : 'warning'

    if (context.verified && result == 'SUCCESS') {
        status = '배포 성공 · 상태 확인 통과'
        color = 'good'
    } else if (context.verified) {
        status = "배포 상태 확인 통과 · 파이프라인 ${result}"
    } else if (result == 'ABORTED') {
        status = phase == 'deploy' ? '백업·배포 중단 · 서버 상태 확인 필요' : '파이프라인 중단 · 배포 미실행'
    } else if (result == 'FAILURE') {
        status = phase == 'deploy' ? '백업·배포 실패 · 복원 결과는 로그 확인' :
            (phase in ['verify', 'desktop-build'] ? '검사·빌드 실패 · 배포 미실행' : '소스 준비 실패 · 배포 미실행')
    } else {
        status = "배포 완료 미확인 · 파이프라인 ${result}"
    }
    // develop은 배포를 먼저 알리고, 배포 뒤 검사·앱 게시는 문제가 있을 때만 다시 알린다(ADR-0166).
    if (context.verified && context.postDeploy == 'pending') {
        status = '배포 성공 · 상태 확인 통과 (검사·앱 게시는 진행 중)'
        color = 'good'
    } else if (context.verified && context.postDeploy == 'verify-failed') {
        status = '배포는 완료 · 배포 뒤 검사 실패 (수정 필요)'
        color = 'danger'
    } else if (context.verified && context.desktopRequired && !context.desktopPublished) {
        status = '웹 배포 확인 · 데스크톱 앱 게시 미완료'
    }

    def revision = context.revision ? context.revision.take(12) : '확인 전'
    def commitMessage = (context.commitMessage?.trim() ?: '확인 불가').replace('\r\n', '\n').replace('\r', '\n')
    // 커밋 본문을 코드 블록으로 표시해 Markdown이나 멘션으로 해석되지 않게 한다.
    def formattedCommitMessage = '    ' + commitMessage.replace('\n', '\n    ')
    def attribution = context.attribution ?: '변경 작성자: 확인 불가\n병합 계정: 확인 불가'
    def service = production ? 'https://k15b103.p.ssafy.io:18443' : 'https://k15b103.p.ssafy.io:28443'
    def links = context.buildUrl ? "[Jenkins 로그](${context.buildUrl}console)" : '실행 링크 확인 불가'
    if (branch in ['master', 'develop']) links += " · [서비스](${service})"
    return [
        color: color,
        text: "**[JOBIS / ${target}] ${status}**\n${attribution}",
        message: "커밋 메시지:\n\n${formattedCommitMessage}\n\n브랜치: ${branch} · 커밋: ${revision}\n실행: #${context.buildNumber ?: '?'} · 결과: ${result}\n${links}"
    ]
}

def readDeploymentCommitMessage() {
    try {
        return sh(script: 'git log -1 --format=%B "$REVISION"', returnStdout: true, encoding: 'UTF-8').trim()
    } catch (org.jenkinsci.plugins.workflow.steps.FlowInterruptedException interrupted) {
        throw interrupted
    } catch (Exception ignored) {
        echo '커밋 메시지 조회 실패. 기존 CI/CD를 계속하며 알림에는 확인 불가로 표시합니다.'
        return ''
    }
}

def readDeploymentAttribution() {
    try {
        withCredentials([string(credentialsId: 'gitlab-api', variable: 'GITLAB_API_TOKEN')]) {
            return sh(script: 'python3 infra/jenkins/notification_authors.py "$REVISION" "$BRANCH_NAME"',
                returnStdout: true, encoding: 'UTF-8').trim()
        }
    } catch (org.jenkinsci.plugins.workflow.steps.FlowInterruptedException interrupted) {
        throw interrupted
    } catch (Exception ignored) {
        echo '작성자 정보 조회 실패. 기존 CI/CD 결과를 유지합니다.'
        return ''
    }
}

def notifyDeploymentResult(String commitMessage = '', String attribution = '', String postDeploy = '') {
    def payload = buildMattermostPayload([
        branch: env.BRANCH_NAME,
        result: currentBuild.currentResult,
        phase: env.PIPELINE_PHASE,
        verified: env.DEPLOY_VERIFIED == 'true',
        desktopRequired: env.DESKTOP_REQUIRED == 'true',
        desktopPublished: env.DESKTOP_PUBLISHED == 'true',
        postDeploy: postDeploy ?: env.POST_DEPLOY,
        revision: env.REVISION ?: env.GIT_COMMIT,
        commitMessage: commitMessage,
        attribution: attribution,
        buildNumber: env.BUILD_NUMBER,
        buildUrl: env.BUILD_URL
    ])
    try {
        withCredentials([string(credentialsId: 'mattermost-webhook', variable: 'MATTERMOST_WEBHOOK')]) {
            // 전송 실패는 아래에서 별도로 기록하고 원래 배포 결과를 유지한다.
            mattermostSend endpoint: env.MATTERMOST_WEBHOOK, color: payload.color,
                text: payload.text, message: payload.message, failOnError: true
        }
    } catch (org.jenkinsci.plugins.workflow.steps.FlowInterruptedException interrupted) {
        throw interrupted
    } catch (Exception ignored) {
        echo 'Mattermost 알림 전송 실패. 원래 CI/CD 결과는 유지하며 Jenkins 시스템 로그를 확인하세요.'
    }
}

// 배포 뒤 검사 중 같은 브랜치에 더 새 커밋이 올라왔는지 확인한다. 조회 실패는 검사를 계속한다.
def newerCommitWaiting() {
    try {
        withCredentials([string(credentialsId: 'gitlab-api', variable: 'GITLAB_API_TOKEN')]) {
            def head = sh(script: 'python3 infra/jenkins/branch_head.py "$BRANCH_NAME"',
                returnStdout: true, encoding: 'UTF-8').trim()
            return head.matches('[0-9a-f]{40}') && head != env.REVISION
        }
    } catch (org.jenkinsci.plugins.workflow.steps.FlowInterruptedException interrupted) {
        throw interrupted
    } catch (Exception ignored) {
        return false
    }
}

// 개발 배포가 끝난 뒤 서비스 시험과 데스크톱 앱 생성·게시를 함께 실행한다.
// 빌드는 한 번에 하나만 실행되므로, 더 새 커밋이 기다리면 남은 작업을 멈추고 자리를 넘긴다.
// 새 커밋의 빌드가 누적된 변경을 다시 검사한다. 앱 게시 중에는 멈추지 않는다.
def runPostDeployWork() {
    def state = [verifyDone: false, desktopDone: false, verifyFailed: false, desktopFailed: false,
        publishing: false, superseded: false]
    try {
        parallel(
            failFast: true,
            'service-tests': {
                try {
                    sh 'bash infra/deploy/ci.sh "$DEPLOY_ENV" verify'
                } catch (org.jenkinsci.plugins.workflow.steps.FlowInterruptedException interrupted) {
                    throw interrupted
                } catch (Exception failure) {
                    state.verifyFailed = true
                    echo "배포 뒤 서비스 시험 실패: ${failure.message}"
                } finally {
                    state.verifyDone = true
                }
            },
            'desktop-preview': {
                try {
                    sh 'bash infra/desktop/prepare.sh "$REVISION"'
                    archiveArtifacts artifacts: 'apps/desktop/release/web-preview/*.exe,apps/desktop/release/web-preview/*.json,apps/desktop/release/web-preview/version.txt', fingerprint: true
                    state.publishing = true
                    sh 'bash infra/desktop/publish.sh "$REVISION"'
                    env.DESKTOP_PUBLISHED = 'true'
                } catch (org.jenkinsci.plugins.workflow.steps.FlowInterruptedException interrupted) {
                    throw interrupted
                } catch (Exception failure) {
                    state.desktopFailed = true
                    echo "데스크톱 앱 생성·게시 실패: ${failure.message}"
                } finally {
                    state.publishing = false
                    state.desktopDone = true
                }
            },
            'newer-commit-watch': {
                def waited = 0
                while (!(state.verifyDone && state.desktopDone)) {
                    sleep time: 10, unit: 'SECONDS'
                    waited += 10
                    if (waited % 30 == 0 && !state.publishing && !(state.verifyDone && state.desktopDone)
                        && newerCommitWaiting()) {
                        state.superseded = true
                        error('더 새 커밋이 대기 중이라 배포 뒤 작업을 멈춥니다.')
                    }
                }
            }
        )
    } catch (Exception stopped) {
        // 사용자가 직접 중단한 경우와 예상하지 못한 오류는 그대로 전달한다.
        if (!state.superseded) throw stopped
    }
    if (state.superseded) {
        env.POST_DEPLOY = 'superseded'
        echo '더 새 커밋의 빌드가 대기 중입니다. 이 커밋의 배포 뒤 검사·앱 게시는 새 빌드가 이어서 수행합니다.'
        return
    }
    if (state.verifyFailed) {
        env.POST_DEPLOY = 'verify-failed'
        error('배포 뒤 서비스 시험 실패. 개발 서버에는 이미 반영됐으므로 수정 커밋이 필요합니다.')
    }
    if (state.desktopFailed) {
        env.POST_DEPLOY = 'desktop-failed'
        error('데스크톱 앱 생성·게시 실패. 웹 배포는 완료됐습니다.')
    }
    env.POST_DEPLOY = 'passed'
}

// checkout 직후 읽어 두어 빌드 실패나 이후 작업 디렉터리 변경에도 같은 커밋을 알린다.
def deploymentCommitMessage = ''
def deploymentAttribution = ''

pipeline {
    agent { label 'jobis-build' }
    options {
        skipDefaultCheckout(true)
        disableConcurrentBuilds()
        timestamps()
        timeout(time: 45, unit: 'MINUTES')
        buildDiscarder(logRotator(numToKeepStr: '20', artifactNumToKeepStr: '5'))
    }
    stages {
        stage('Checkout') {
            steps {
                script { env.PIPELINE_PHASE = 'checkout' }
                deleteDir()
                checkout scm
                script {
                    if (!(env.BRANCH_NAME in ['master', 'develop'])) {
                        error('master와 develop만 배포할 수 있습니다.')
                    }
                    env.DEPLOY_ENV = env.BRANCH_NAME == 'master' ? 'prod' : 'dev'
                    env.DESKTOP_REQUIRED = env.BRANCH_NAME == 'develop' ? 'true' : 'false'
                    env.REVISION = sh(script: 'git rev-parse HEAD', returnStdout: true).trim()
                    deploymentCommitMessage = readDeploymentCommitMessage()
                    deploymentAttribution = readDeploymentAttribution()
                }
            }
        }
        // develop은 이미지를 만들어 먼저 배포하고 서비스 시험·데스크톱 앱은 배포 뒤에 실행한다.
        // master는 서비스 시험을 통과해야 배포한다(ADR-0166).
        stage('Build images') {
            when { branch 'develop' }
            steps {
                script { env.PIPELINE_PHASE = 'verify' }
                sh 'bash infra/deploy/ci.sh "$DEPLOY_ENV" build'
            }
        }
        stage('Verify and build') {
            when { branch 'master' }
            steps {
                script { env.PIPELINE_PHASE = 'verify' }
                sh 'bash infra/deploy/ci.sh "$DEPLOY_ENV" all'
            }
        }
        stage('Backup and deploy') {
            steps {
                script { env.PIPELINE_PHASE = 'deploy' }
                sh 'bash infra/deploy/deploy.sh "$DEPLOY_ENV" "$REVISION"'
                script { env.DEPLOY_VERIFIED = 'true' }
            }
        }
        stage('Verify after deploy') {
            when { branch 'develop' }
            steps {
                script {
                    env.PIPELINE_PHASE = 'post-deploy'
                    notifyDeploymentResult(deploymentCommitMessage, deploymentAttribution, 'pending')
                    env.DEPLOY_NOTIFIED = 'true'
                    runPostDeployWork()
                }
            }
        }
        stage('Retention cleanup') {
            when { branch 'develop' }
            steps {
                // 앱 게시가 끝난 뒤 current·previous를 다시 읽어 오래된 결과만 정리한다.
                sh 'python3 infra/deploy/retention.py --apply --revision "$REVISION"'
            }
        }
    }
    post {
        always {
            script {
                // develop은 배포 직후 이미 알렸다. 배포 뒤 작업까지 문제없이 끝났으면 다시 알리지 않는다.
                if (!(env.DEPLOY_NOTIFIED == 'true' && currentBuild.currentResult == 'SUCCESS')) {
                    notifyDeploymentResult(deploymentCommitMessage, deploymentAttribution)
                }
            }
        }
        success {
            echo "배포 검증 통과: ${env.DEPLOY_ENV} ${env.REVISION}"
        }
        failure {
            echo 'CI 또는 배포 실패. 배포 로그와 이전 이미지 복원 결과를 확인하세요.'
        }
    }
}
