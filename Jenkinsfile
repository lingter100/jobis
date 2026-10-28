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
    if (context.verified && context.desktopRequired && !context.desktopPublished) {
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

def notifyDeploymentResult(String commitMessage = '', String attribution = '') {
    def payload = buildMattermostPayload([
        branch: env.BRANCH_NAME,
        result: currentBuild.currentResult,
        phase: env.PIPELINE_PHASE,
        verified: env.DEPLOY_VERIFIED == 'true',
        desktopRequired: env.DESKTOP_REQUIRED == 'true',
        desktopPublished: env.DESKTOP_PUBLISHED == 'true',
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
        stage('Verify and build') {
            steps {
                script { env.PIPELINE_PHASE = 'verify' }
                sh 'bash infra/deploy/ci.sh "$DEPLOY_ENV"'
            }
        }
        stage('Build desktop preview') {
            when { branch 'develop' }
            steps {
                script { env.PIPELINE_PHASE = 'desktop-build' }
                sh 'bash infra/desktop/prepare.sh "$REVISION"'
                archiveArtifacts artifacts: 'apps/desktop/release/web-preview/*.exe,apps/desktop/release/web-preview/*.json,apps/desktop/release/web-preview/version.txt', fingerprint: true
            }
        }
        stage('Backup and deploy') {
            steps {
                script { env.PIPELINE_PHASE = 'deploy' }
                sh 'bash infra/deploy/deploy.sh "$DEPLOY_ENV" "$REVISION"'
                script { env.DEPLOY_VERIFIED = 'true' }
            }
        }
        stage('Publish desktop preview') {
            when { branch 'develop' }
            steps {
                script { env.PIPELINE_PHASE = 'desktop-publish' }
                sh 'bash infra/desktop/publish.sh "$REVISION"'
                script { env.DESKTOP_PUBLISHED = 'true' }
            }
        }
    }
    post {
        always {
            script { notifyDeploymentResult(deploymentCommitMessage, deploymentAttribution) }
        }
        success {
            echo "배포 검증 통과: ${env.DEPLOY_ENV} ${env.REVISION}"
        }
        failure {
            echo 'CI 또는 배포 실패. 배포 로그와 이전 이미지 복원 결과를 확인하세요.'
        }
    }
}
