// 병합 전에 관리자가 등록한다. job 실행·배포·executor 증가는 하지 않는다.
import jenkins.model.Jenkins
import org.jenkinsci.plugins.workflow.job.WorkflowJob
import org.jenkinsci.plugins.workflow.cps.CpsScmFlowDefinition
import hudson.plugins.git.GitSCM
import hudson.plugins.git.UserRemoteConfig
import hudson.plugins.git.BranchSpec

def j = Jenkins.get()
def job = j.getItem('jobis-post-deploy') ?: j.createProject(WorkflowJob, 'jobis-post-deploy')
def scm = new GitSCM(
    [new UserRemoteConfig('https://lab.ssafy.com/s15-final/S15P31B103.git', null, null, 'gitlab-checkout')],
    [new BranchSpec('*/develop')], false, [], null, null, [])
def definition = new CpsScmFlowDefinition(scm, 'Jenkinsfile.verify')
definition.setLightweight(true)
job.setDefinition(definition)
job.setDescription('개발 배포 뒤 서비스 검사·앱 입력 확인·필요한 EXE 게시. 단일 executor 유지, 오래된 실행 양보')
job.save()
println('후속 검증 job 등록 완료. 실행은 예약하지 않았습니다.')
