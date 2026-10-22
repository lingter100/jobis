// 초기 MR의 코드를 실제 Jenkins agent에서 검사한다. 보호 브랜치 병합이나 배포는 수행하지 않는다.
import jenkins.model.Jenkins
import org.jenkinsci.plugins.workflow.job.WorkflowJob
import org.jenkinsci.plugins.workflow.cps.CpsFlowDefinition

def j = Jenkins.get()
def job = j.getItem('jobis-cicd-validation') ?: j.createProject(WorkflowJob, 'jobis-cicd-validation')
job.setDefinition(new CpsFlowDefinition('''
pipeline {
  agent { label 'jobis-build' }
  options { timestamps(); disableConcurrentBuilds(); timeout(time: 45, unit: 'MINUTES'); buildDiscarder(logRotator(numToKeepStr: '5')) }
  stages {
    stage('Checkout CI/CD MR') {
      steps {
        deleteDir()
        git branch: 'feature/jenkins-cicd', credentialsId: 'gitlab-checkout', url: 'https://lab.ssafy.com/s15-final/S15P31B103.git'
      }
    }
    stage('Validate development images') { steps { sh 'bash infra/deploy/ci.sh dev' } }
    stage('Validate production images') { steps { sh 'bash infra/deploy/ci.sh prod' } }
  }
}
''', true))
job.setDescription('최초 CI/CD MR 검증 전용. dev/prod 이미지를 검사하며 실제 배포·DB 변경은 하지 않음. 초기 도입 완료 후 비활성화.')
job.save()
println('Validation job configured. Schedule only after the reviewed source branch has been pushed.')
