// 최초 설치 전용. 비밀번호는 저장소 밖의 0600 파일에서 읽고 로그에 남기지 않는다.
import jenkins.model.Jenkins
import jenkins.model.JenkinsLocationConfiguration
import jenkins.install.InstallState
import hudson.security.HudsonPrivateSecurityRealm
import hudson.security.FullControlOnceLoggedInAuthorizationStrategy

def j = Jenkins.get()
def passwordFile = new File(j.rootDir, 'secrets/jobis-bootstrap-password')
def marker = new File(j.rootDir, '.jobis-security-initialized')
if (!marker.exists()) {
    if (!passwordFile.isFile()) throw new IllegalStateException('관리자 초기 비밀번호 파일이 필요합니다.')
    def realm = new HudsonPrivateSecurityRealm(false)
    realm.createAccount('jobis-admin', passwordFile.text.trim())
    j.setSecurityRealm(realm)
    def strategy = new FullControlOnceLoggedInAuthorizationStrategy()
    strategy.setAllowAnonymousRead(false)
    j.setAuthorizationStrategy(strategy)
    j.setNumExecutors(0)
    j.setSlaveAgentPort(-1)
    JenkinsLocationConfiguration.get().setUrl('https://k15b103.p.ssafy.io:38443/')
    j.setInstallState(InstallState.INITIAL_SETUP_COMPLETED)
    j.save()
    marker.text = '초기 보안 설정 적용 완료\n'
}
