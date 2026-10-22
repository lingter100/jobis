// 관리자가 Jenkins CLI groovy 명령으로 최초 구성에 적용한다. 비밀 값은 출력하지 않는다.
import groovy.json.JsonSlurper
import jenkins.model.Jenkins
import hudson.model.Node
import hudson.slaves.DumbSlave
import hudson.slaves.JNLPLauncher
import hudson.slaves.RetentionStrategy
import hudson.util.Secret
import hudson.security.GlobalMatrixAuthorizationStrategy
import com.cloudbees.plugins.credentials.CredentialsScope
import com.cloudbees.plugins.credentials.SystemCredentialsProvider
import com.cloudbees.plugins.credentials.domains.Domain
import com.cloudbees.plugins.credentials.impl.UsernamePasswordCredentialsImpl
import org.jenkinsci.plugins.plaincredentials.impl.StringCredentialsImpl
import io.jenkins.plugins.gitlabserverconfig.servers.GitLabServer
import io.jenkins.plugins.gitlabserverconfig.servers.GitLabServers
import io.jenkins.plugins.gitlabbranchsource.GitLabSCMSource
import io.jenkins.plugins.gitlabbranchsource.BranchDiscoveryTrait
import jenkins.scm.impl.trait.RegexSCMHeadFilterTrait
import jenkins.branch.BranchSource
import org.jenkinsci.plugins.workflow.multibranch.WorkflowMultiBranchProject
import org.jenkinsci.plugins.workflow.multibranch.WorkflowBranchProjectFactory
import com.cloudbees.hudson.plugins.folder.computed.DefaultOrphanedItemStrategy
import com.cloudbees.hudson.plugins.folder.computed.PeriodicFolderTrigger

def j = Jenkins.get()
def authorization = new GlobalMatrixAuthorizationStrategy()
authorization.add(Jenkins.ADMINISTER, 'jobis-admin')
j.setAuthorizationStrategy(authorization)
def token = new JsonSlurper().parse(new File(j.rootDir, 'secrets/jobis-gitlab-bootstrap.json')).token
// 보호 브랜치의 상태 보고는 merge 권한이 필요하여 API 전용 프로젝트 토큰을 분리한다.
def apiToken = new JsonSlurper().parse(new File(j.rootDir, 'secrets/jobis-gitlab-api-bootstrap.json')).token
def webhookSecret = new File(j.rootDir, 'secrets/jobis-webhook-token').text.trim()
def store = SystemCredentialsProvider.getInstance().getStore()
def domain = Domain.global()
def credentials = [
    new StringCredentialsImpl(CredentialsScope.GLOBAL, 'gitlab-api', 'Jobis GitLab protected branch status API token', Secret.fromString(apiToken)),
    new UsernamePasswordCredentialsImpl(CredentialsScope.GLOBAL, 'gitlab-checkout', 'Jobis GitLab checkout', 'oauth2', token),
    new StringCredentialsImpl(CredentialsScope.GLOBAL, 'gitlab-webhook', 'GitLab webhook shared secret', Secret.fromString(webhookSecret))
]
credentials.each { credential ->
    def existing = store.getCredentials(domain).find { it.id == credential.id }
    if (existing) store.updateCredentials(domain, existing, credential)
    else store.addCredentials(domain, credential)
}
def server = new GitLabServer('https://lab.ssafy.com', 'ssafy-gitlab', 'gitlab-api')
server.setManageWebHooks(false)
server.setManageSystemHooks(false)
server.setWebhookSecretCredentialsId('gitlab-webhook')
GitLabServers.get().setServers([server])
GitLabServers.get().save()

if (!j.getNode('jobis-builder')) {
    def agent = new DumbSlave('jobis-builder', '/var/lib/jobis-builder', new JNLPLauncher())
    agent.setNumExecutors(1)
    agent.setLabelString('jobis-build')
    agent.setMode(Node.Mode.EXCLUSIVE)
    agent.setRetentionStrategy(new RetentionStrategy.Always())
    j.addNode(agent)
}
def agentSecretFile = new File(j.rootDir, 'secrets/jobis-agent-secret')
agentSecretFile.text = j.getNode('jobis-builder').toComputer().getJnlpMac()
agentSecretFile.setReadable(false, false)
agentSecretFile.setWritable(false, false)
agentSecretFile.setReadable(true, true)
agentSecretFile.setWritable(true, true)

def job = j.getItem('jobis') ?: j.createProject(WorkflowMultiBranchProject, 'jobis')
def source = new GitLabSCMSource('ssafy-gitlab', 's15-final', 's15-final/S15P31B103')
source.setId('jobis-gitlab-source')
source.setCredentialsId('gitlab-checkout')
source.setTraits([new BranchDiscoveryTrait(3), new RegexSCMHeadFilterTrait('^(master|develop)$')])
job.setSourcesList([new BranchSource(source)])
def factory = new WorkflowBranchProjectFactory()
factory.setScriptPath('Jenkinsfile')
job.setProjectFactory(factory)
job.setOrphanedItemStrategy(new DefaultOrphanedItemStrategy(true, '7', '10'))
job.addTrigger(new PeriodicFolderTrigger('1d'))
job.setDescription('develop 개발 / master 운영: 검사, 이미지 빌드, DB 백업, 배포 및 상태 검증')
job.save()
j.save()
job.scheduleBuild2(0)
println('Jenkins credentials, GitLab server, agent and multibranch job configured.')
