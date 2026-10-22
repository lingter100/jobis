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
                deleteDir()
                checkout scm
                script {
                    if (!(env.BRANCH_NAME in ['master', 'develop'])) {
                        error('master와 develop만 배포할 수 있습니다.')
                    }
                    env.DEPLOY_ENV = env.BRANCH_NAME == 'master' ? 'prod' : 'dev'
                    env.REVISION = sh(script: 'git rev-parse HEAD', returnStdout: true).trim()
                }
            }
        }
        stage('Verify and build') {
            steps {
                sh 'bash infra/deploy/ci.sh "$DEPLOY_ENV"'
            }
        }
        stage('Backup and deploy') {
            steps {
                sh 'bash infra/deploy/deploy.sh "$DEPLOY_ENV" "$REVISION"'
            }
        }
    }
    post {
        success {
            echo "배포 검증 통과: ${env.DEPLOY_ENV} ${env.REVISION}"
        }
        failure {
            echo 'CI 또는 배포 실패. 배포 로그와 이전 이미지 복원 결과를 확인하세요.'
        }
    }
}
