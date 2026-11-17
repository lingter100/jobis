// 웹 배포와 긴 후속 검증을 별도 job으로 분리한다(ADR-0178).
def stepsImpl
def commitMessage = ''
def attribution = ''
pipeline {
    agent { label 'jobis-build' }
    parameters {
        booleanParam(name: 'FORCE_DEPLOY', defaultValue: false, description: '문서 생략 없이 전체 빌드·검사·배포 실행')
    }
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
                deleteDir()
                checkout scm
                script {
                    env.PIPELINE_PHASE = 'checkout'
                    if (!(env.BRANCH_NAME in ['master', 'develop'])) error('master와 develop만 배포할 수 있습니다.')
                    env.DEPLOY_ENV = env.BRANCH_NAME == 'master' ? 'prod' : 'dev'
                    env.REVISION = sh(script: 'git rev-parse HEAD', returnStdout: true).trim()
                    stepsImpl = load 'infra/jenkins/pipeline_steps.groovy'
                    commitMessage = stepsImpl.readDeploymentCommitMessage()
                    attribution = stepsImpl.readDeploymentAttribution()
                    stepsImpl.classifyDocumentationChange()
                }
            }
        }
        stage('Build images') {
            when { allOf { branch 'develop'; expression { env.DOCS_ONLY != 'true' } } }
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
            when { expression { env.DOCS_ONLY != 'true' } }
            steps {
                script { env.PIPELINE_PHASE = 'deploy' }
                sh 'bash infra/deploy/deploy.sh "$DEPLOY_ENV" "$REVISION"'
                script { env.DEPLOY_VERIFIED = 'true' }
            }
        }
        stage('Schedule verification') {
            when { allOf { branch 'develop'; expression { env.DOCS_ONLY != 'true' } } }
            steps {
                script {
                    env.PIPELINE_PHASE = 'post-deploy'
                    stepsImpl.schedulePostDeployWork()
                    stepsImpl.notifyDeploymentResult(commitMessage, attribution, 'pending')
                    env.DEPLOY_NOTIFIED = 'true'
                }
            }
        }
    }
    post {
        always {
            script {
                if (env.DOCS_ONLY != 'true' && !(env.DEPLOY_NOTIFIED == 'true' && currentBuild.currentResult == 'SUCCESS')) {
                    if (stepsImpl != null) stepsImpl.notifyDeploymentResult(commitMessage, attribution)
                    else {
                        try {
                            withCredentials([string(credentialsId: 'mattermost-webhook', variable: 'MATTERMOST_WEBHOOK')]) {
                                mattermostSend endpoint: env.MATTERMOST_WEBHOOK, color: 'danger', failOnError: false,
                                    text: '[JOBIS] 소스 준비 실패 · 배포 미실행', message: env.BUILD_URL ?: 'Jenkins 로그 확인 필요'
                            }
                        } catch (org.jenkinsci.plugins.workflow.steps.FlowInterruptedException interrupted) {
                            throw interrupted
                        } catch (Exception ignored) {
                            echo '소스 준비·알림 전송 실패. Jenkins 로그를 확인하세요.'
                        }
                    }
                }
            }
        }
        success {
            script {
                currentBuild.description = env.DOCS_ONLY == 'true' ? "docs-only:${env.LAST_VERIFIED_REVISION}" : "deployed:${env.REVISION}"
                echo env.DOCS_ONLY == 'true' ? '문서 변경 확인 완료 · 기존 배포 유지' : '배포 상태 확인 통과 · 개발 후속 검증은 별도 job에서 확인'
            }
        }
    }
}
