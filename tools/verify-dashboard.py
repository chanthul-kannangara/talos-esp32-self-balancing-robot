from playwright.sync_api import sync_playwright
from pathlib import Path
import sys

out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
errors = []
with sync_playwright() as harness:
    browser=harness.chromium.launch(channel="chrome",headless=True,args=['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-background-networking'])
    page=browser.new_page(viewport={'width':1440,'height':950},reduced_motion='reduce')
    page.route("**/*",lambda route: route.continue_() if route.request.url.startswith(('http://127.0.0.1:', 'data:', 'blob:', 'file:')) else route.abort())
    page.route("**/src/services/authApi.js*",lambda route: route.fulfill(content_type="application/javascript",body='export function listenToAuthState(callback){ callback(location.search.includes("mock") ? {email:"operator@example.invalid"} : null);return ()=>{} } export function resetPassword(){} export function signOutUser(){} export function signInWithEmail(){} export function getAuthErrorMessage(){}'))
    page.route("**/src/services/firebaseClient.js*",lambda route: route.fulfill(content_type="application/javascript",body='export const database = {};'))
    page.route("**/*firebase_database*.js*",lambda route:route.fulfill(content_type="application/javascript",body="""export const ref=(database,path)=>path; export const serverTimestamp=()=>Date.now(); export const set=()=>{throw Error('No database')};window.writes=[];let listeners={};export const update=async(path,patch)=>{window.writes.push(patch); if(window.onMockWrite)window.onMockWrite(patch)};window.emitStatus=(value)=>{window.fixture=value;listeners.robot?.({val:()=>value});listeners["robot/status/actionAck"]?.({val:()=>value?.status?.actionAck})};export const onValue=(path,callback,error)=>{listeners[path]=callback;if(path=="robot"){window.dbError=error;window.emitStatus(window.fixture??{})}if(path==".info/connected")callback({val:()=>true});return ()=>{delete listeners[path]}}"""))
    page.on("pageerror", lambda error: errors.append(str(error)[:220]))
    base='http://127.0.0.1:4187/'
    def show(name,full=False):
        page.screenshot(path=str(out/(name+'.png')),full_page=full,animations="disabled",timeout=12000)
    def go(url):
        page.goto(base+url,wait_until="domcontentloaded",timeout=25000)
        page.wait_for_timeout(1500)
    def status(**fields):
        page.evaluate("""fields => {const now = Date.now();window.emitStatus({control:{armed:false,speed:40,mode:'manual'},status:{online:true,firmware:'talos-control-v18-candidate',controlProtocolVersion:2,controlBootId:42,poseBootId:42,poseSafetyEpoch:1,leftEncoderI2cOk:true,rightEncoderI2cOk:true,leftEncoderRaw:3616,rightEncoderRaw:642,legSettledMs:0,legSettleRequiredMs:1200,legTrackingSpeedDps:0.6,legTrackingErrorDeg:0.3,heightTrajectoryActive:false,controlSafetyEpoch:1,controlUptimeMs:14000,controlUpdatedAt:now,updatedAt:now,standingEnabled:false,balancingEnabled:false,state:'disarmed',armRequested:false,emergencyStopActive:false,controlOwner:'dashboard',tilt:-1.2,roll:3.2,gyroY:-0.1,pidOutput:0,leftEncoderDeg:317.8,rightEncoderDeg:56.4,leftMagneticStatus:39,rightMagneticStatus:39,leftEncoderSampleAgeMs:4,rightEncoderSampleAgeMs:3,leftEncoderSign:1,rightEncoderSign:1,encodersHealthy:true,imuSampleHealthy:true,measuredControlHz:499.8,legLeftUs:1500,legRightUs:1500,wheelLeftUs:1500,wheelRightUs:1500,armEdgePending:false,legsSettled:false,holdBlockedReason:'',standBlockedReason:'',balanceBlockedReason:'',heightCalibrationValid:false,benchModeActive:false,jointControlSupported:true,...fields}})}""",fields)
        page.wait_for_timeout(210)
    def legacy():
        status(firmware='talos-stable-control-v17',controlProtocolVersion=None,leftMagneticStatus=51,rightMagneticStatus=55,encodersHealthy=False,armRequested=True,armEdgePending=True,state='sensor-fault',controlUpdatedAt=None)
        page.evaluate("""()=>{window.fixture.control.armed=true;window.emitStatus(window.fixture)}""")
        page.wait_for_timeout(200)
    def tab(id):
        page.locator('#tab-'+id).click()
        page.wait_for_timeout(250)
    go('?mock')
    assert page.evaluate("typeof window.emitStatus === 'function'")
    def button(text):
        return page.get_by_role('button', name=text, exact=True)
    def checked():
        return page.locator('.op-check input:visible').first
    def refresh(**fields):
        page.evaluate("""fields=>{ Object.assign(window.fixture.status,{controlUpdatedAt:Date.now(),updatedAt:Date.now()},fields); window.emitStatus(window.fixture)}""",fields)
        page.wait_for_timeout(120)
    def action(name):
        return page.evaluate("()=>window.writes.at(-1)?.actionRequest?.action")==name
    def views():
        return page.locator(".motion-card").inner_text()
    page.set_default_timeout(5000)
    page.on('dialog', lambda dialog: dialog.accept())
    page.evaluate("""()=>{window.onMockWrite=patch=>{
       const req = patch.actionRequest;
       Object.assign(window.fixture.control,patch);
       if(!req || window.withhold){window.emitStatus(window.fixture);return}
       const status=window.fixture.status;
       const reject=window.rejectNext;
       window.rejectNext=false;
       setTimeout(()=>{
       if (!reject) {
         if(['hold-current','stand'].includes(req.action)) Object.assign(status,{standingEnabled:true,legsSettled:false,legSettledMs:600,legTrackingSpeedDps:1.5});
         if(req.action==='balance') Object.assign(status,{armRequested:true,balancingEnabled:true,state:'armed'});
         if(req.action==='off') Object.assign(status,{standingEnabled:false,balancingEnabled:false,state:'disarmed',armRequested:false,armEdgePending:false,controlSafetyEpoch:2,poseSafetyEpoch:2,legSettledMs:0,legsSettled:false});
         if(req.action==='bench-hold') Object.assign(status,{benchModeActive:true,standingEnabled:true});
       }
       Object.assign(status,{updatedAt:Date.now(),controlUpdatedAt:Date.now(),actionAck:{id:req.id,state:reject?'rejected':'accepted',message:req.action+(reject?' refused':' accepted')}});
       window.emitStatus(window.fixture);
       },80)
    }}""")
    status()
    assert button('Hold current').is_disabled() and button('Balance on').is_disabled()
    assert page.evaluate("()=>window.writes.length")==0
    checked().check()
    assert not button('Hold current').is_disabled(), views()
    button('Hold current').click()
    page.wait_for_selector(".settle-progress")
    assert action('hold-current') and button('Balance on').is_disabled()
    refresh(legsSettled=True,legSettledMs=1200)
    assert button('Balance on').is_enabled(), views()
    button('Balance on').click()
    button('Balancing').wait_for()
    assert action('balance')
    assert button('Forward').is_enabled()
    button('Forward').click()
    page.wait_for_timeout(220)
    assert action('forward')
    button('Stop drive').click()
    page.wait_for_timeout(220)
    assert action('stop') and button('Balancing').is_visible()
    button('All off').click()
    page.wait_for_timeout(250)
    assert action('off') and not checked().is_checked()
    assert button('Hold current').is_disabled()
    print('PASS hold, settle, balance, drive, drive stop, all off')
    status()
    checked().check()
    page.evaluate('window.rejectNext=true')
    button('Hold current').click()
    page.wait_for_timeout(260)
    assert not checked().is_checked() and 'hold-current refused' in views(),views()
    checked().check()
    page.evaluate('window.withhold=true')
    button('Hold current').click()
    page.wait_for_timeout(210)
    assert action('hold-current') and button('Hold current').is_disabled()
    page.evaluate('window.withhold=false')
    button('All off').click()
    page.wait_for_timeout(240)
    assert action('off') and 'off accepted' in views(),views()
    print('PASS rejection and preemption')
    status()
    checked().check()
    refresh(poseBootId=91)
    assert not checked().is_checked() and button("Hold current").is_disabled()
    refresh(poseBootId=42)
    assert not checked().is_checked()
    refresh(leftMagneticStatus=0x37,encodersHealthy=False)
    assert checked().is_disabled() and 'weak field' in views().lower()
    status(state="sensor-fault",imuFaultReason="imu-motion")
    assert checked().is_disabled() and 'latched' in views()
    legacy()
    assert checked().is_disabled() and button("Balance on").is_disabled()
    button("All off").click()
    page.wait_for_timeout(220)
    stop=page.evaluate("window.writes.at(-1)")
    assert stop['actionRequest'] is None and stop['armed']==False and stop['command']=='stop' and 'emergencyStopNonce' in stop
    assert 'not confirmed' in page.locator('.cutoff').inner_text()
    print('PASS boot mismatch, weak magnet, IMU latch, V17 lock and unconfirmed stop')
    status()
    tab('posture')
    checked().check()
    page.locator('.height-calibration summary').click()
    button('Capture bent').click()
    page.wait_for_timeout(240)
    assert action('capture-bent')
    assert 'postureCommand' not in page.evaluate("window.writes.at(-1)")
    refresh(rightMagneticStatus=55)
    assert button('Capture bent').is_disabled()
    print('PASS capture uses session and healthy sensors')
    cad_fetches=[]
    page.on('request', lambda request: cad_fetches.append(1) if request.url.endswith('/models/talos-assembly.glb') else None)
    go('?mock')
    assert button('Hold current').is_disabled() and button('Forward').is_disabled()
    assert 'Unknown' in views()
    tab('tuning')
    assert page.locator('.cutoff-options [aria-pressed=true]').count()==0
    assert not page.locator('.cutoff-options button:enabled, .primary-apply-button:enabled').count()
    assert 'No confirmed cutoff' in page.locator('.applied-value').inner_text()
    tab('control')
    status()
    checked().check()
    page.evaluate("""()=>{Object.assign(window.fixture.status,{updatedAt:Date.now()-4500,controlUpdatedAt:Date.now()-4500});window.emitStatus(window.fixture)}""")
    page.wait_for_timeout(330)
    assert 'Delayed' in page.locator('.monitor').inner_text()
    assert button('Hold current').is_disabled() and not checked().is_checked()
    page.locator('.pose-model__canvas:visible').first.wait_for()
    status(imuSampleHealthy=False,tilt=12.3,roll=-4.5)
    assert checked().is_disabled() and button('Balance on').is_disabled()
    assert '12.3' not in page.locator('.pose-angles:visible').inner_text()
    assert '4.5' not in page.locator('.pose-angles:visible').inner_text()
    assert page.evaluate("()=>window.writes.length")==0
    print("PASS no signal, unconfirmed cutoff, delayed feed and incomplete IMU cannot issue motion")
    cad_fetches.clear()
    go('?mock')
    writes_before=page.evaluate("()=>window.writes.length")
    page.set_default_timeout(6500)
    def check_upright():
        slanted = page.evaluate("""()=> Array.from(document.querySelectorAll('#root *'))
          .filter(element => element.getClientRects().length && getComputedStyle(element).fontStyle !== 'normal')
          .map(element => element.nodeName + ' ' + element.textContent.slice(0, 60))""")
        assert not slanted, slanted[:5]

    def check_fit():
        check_upright()
        dimensions=page.evaluate('''()=>[document.documentElement.clientWidth,document.documentElement.scrollWidth]''')
        assert dimensions[1]<=dimensions[0]+1, (dimensions,page.locator('.workspace-tab.is-active').inner_text())
        assert page.locator('.cutoff button').is_visible()
        text = page.locator('body').inner_text()
        assert not any(word in text for word in ['NaN','undefined','Infinity'])
    def calibrated(**fields):
        status(heightCalibrationValid=True,extendedHeightCaptured=True,bentHeightCaptured=True,
               leftExtendedEncoderDeg=349.8,rightExtendedEncoderDeg=86.4,extensionPercent=44.3,
               leftBendLimitDeg=51,rightBendLimitDeg=50,deviceAuthEnabled=True,lastStopReason='manual-stop',**fields)
    def reset_scroll():
        page.evaluate("window.scrollTo({top:0,behavior:'instant'})")
        page.wait_for_timeout(180)
    tab('control')
    calibrated(standingEnabled=True,legSettledMs=780)
    page.wait_for_selector('.pose-model[data-render-state=ready]')
    reset_scroll()
    cad=page.locator(".pose-model__canvas:visible").first
    assert cad.get_attribute('data-cad-pitch')=='1.20' and cad.get_attribute('data-roll')=='3.20'
    left=float(cad.get_attribute('data-left-bend'))
    right=float(cad.get_attribute('data-right-bend'))
    assert 31<left<33 and 29<right<31
    show("Control-desktop",True)
    page.evaluate("""()=>{Object.assign(window.fixture.status,{leftEncoderRaw:3500,leftEncoderDeg:3500*360/4096,rightMagneticStatus:55,rightEncoderRaw:624,rightEncoderDeg:624*360/4096,encodersHealthy:false,updatedAt:Date.now()});window.emitStatus(window.fixture)}""")
    page.wait_for_function("([node, previous]) => Number(node.dataset.leftBend) > previous + 9",
                           arg=[cad.element_handle(), left])
    assert float(cad.get_attribute('data-left-bend'))>left+9 and float(cad.get_attribute('data-right-bend'))==right
    print("PASS pitch and roll mapping, independent healthy hip, weak hip held")
    tab("telemetry")
    legacy()
    reset_scroll()
    show('Telemetry-warning',True)
    page.get_by_text('Inspect recorded leg test',exact=True).click()
    page.wait_for_selector('.trace-replay .pose-model[data-render-state=ready]')
    page.get_by_role('button',name='Next sample',exact=True).click()
    page.wait_for_function("node => Number(node.dataset.leftBend) > 4", arg=cad.element_handle())
    assert page.locator('.play-caption b').inner_text()=='Left bent'
    page.get_by_role('button',name='Side',exact=True).click()
    page.get_by_role('button',name='Play',exact=True).click()
    page.get_by_role('button',name='Pause',exact=True).click()
    assert page.evaluate("()=>window.writes.length")==writes_before
    print('PASS recorded leg test and no view writes')
    sizes = [(1366,768),(820,1024),(390,844),(320,640)]

    def resize_view(width, height):
        page.set_viewport_size({'width':width,'height':height})
        # Keep the same mock alive while exercising its responsive layout.
        page.evaluate("""async () => {
          const now = Date.now();
          window.fixture.status.updatedAt = now;
          if (window.fixture.status.controlUpdatedAt != null) window.fixture.status.controlUpdatedAt = now;
          window.emitStatus(window.fixture);
          window.scrollTo({top:0,behavior:'instant'});
          await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
        }""")
        page.wait_for_function("window.scrollY === 0")

    for section in ['control','posture','telemetry','connections','tuning']:
        tab(section)
        if section=='telemetry': legacy()
        else: calibrated()
        for width,height in sizes:
            resize_view(width, height)
            check_fit()
            if section=='control' and width in (390,1366):
                page.wait_for_selector('.pose-model[data-render-state=ready]')
                show("Control-"+str(width),True)
            if section=='posture' and width in (390,1366):
                show("Posture-"+str(width),True)
            if section=='connections':
                assert page.get_by_text('Open viewer',exact=True).is_visible()
            if section=='telemetry' and width==390: show('Telemetry-phone',True)
    tab('control')
    calibrated(standingEnabled=True,legsSettled=True,legSettledMs=1200)
    for width,height in [(1366,768),(390,844)]:
        resize_view(width, height)
        page.locator('button.theme-toggle').click()
        page.locator('html[data-theme=dark]').wait_for()
        page.wait_for_selector('.pose-model[data-render-state=ready]')
        check_fit()
        show('Control-dark-'+str(width),True)
        page.locator('button.theme-toggle').click()
    print("PASS five views at four viewport sizes")
    assert page.evaluate("()=>window.writes.length")==writes_before
    assert len(cad_fetches)==1, len(cad_fetches)
    print('PASS a single CAD download across all workspace views')
    page.set_viewport_size({'width':1366,'height':800})
    go('')
    page.locator('input[type=password]').wait_for()
    page.get_by_role('button',name='Show password',exact=True).click()
    page.get_by_role('button',name='Hide password',exact=True).click()
    check_upright()
    show('Sign-in',True)
    page.set_viewport_size({'width':360,'height':790})
    check_upright()
    show('Sign-in-phone',True)
    page.locator('button.theme-toggle').click()
    page.set_viewport_size({'width':1366,'height':768})
    page.wait_for_timeout(250)
    check_upright()
    show('Sign-in-night-desktop',False)
    page.locator('button.theme-toggle').click()
    print('PASS upright typography on sign-in, desktop and phone dashboard views')
    go('?preview-dashboard')
    assert page.locator('.cutoff button').is_disabled()
    assert page.evaluate("()=>window.writes.length")==0
    print('PASS login visibility toggle and locked preview')
    page.add_init_script(r"""(()=>{
        let input, sequence=0;
        const commands = [];
        const port = {
          open: async options => {window.testBaud=options.baudRate},
          setSignals: async () => {},
          readable: new ReadableStream({start(controller){input=controller}}),
          writable: new WritableStream({write(bytes){commands.push(new TextDecoder().decode(bytes).trim())}}),
          close: async () => {window.testClosed=true}
        };
        const serial = new EventTarget();
        serial.requestPort=async()=>port;
        Object.defineProperty(navigator,'serial',{value:serial});
        window.testPort = serial;
        window.testCommands=commands;
        window.usbSample = (changes={}) => {
          const packet = {talosPose:1, boot:500, seq:++sequence,us:sequence*30000,a:[6.8,-3.2,0,0],
            e:[3616,642,39,39,4,3], b:[1,1], c:[1,350,86,1,1],
            m:[1500,1500,1500,1500],h:[1,1,0,0,0],hz:499,p:0,f:"none",...changes};
          input.enqueue(new TextEncoder().encode(JSON.stringify(packet)+"\n"));
        };
    })()""")
    go('?mock')
    assert page.evaluate("window.testPort===navigator.serial && !!window.testPort")
    button('Connect USB').click()
    button('Disconnect').wait_for()
    assert page.evaluate('window.testBaud')==115200
    page.evaluate("window.usbSample()")
    page.wait_for_function("document.querySelector('.pose-model__canvas').dataset.cadPitch==='-6.80'")
    assert cad.get_attribute("data-roll")=="-3.20"
    assert float(cad.get_attribute("data-left-bend"))>32
    held=float(cad.get_attribute("data-right-bend"))
    page.evaluate("""()=>{for(let sample=0;sample<10;sample++) window.usbSample({e:[3600-sample*10,542,39,55,3,3]})}""")
    page.wait_for_function("Number(document.querySelector('.pose-model__canvas').dataset.leftBend)>41")
    assert float(cad.get_attribute("data-right-bend"))==held
    assert button("Hold current").is_disabled() and button("Balance on").is_disabled()
    page.get_by_text("USB feed stale", exact=True).wait_for()
    assert float(cad.get_attribute("data-right-bend"))==held
    page.evaluate("window.usbSample({a:[-8,5,0,0],e:[3540,650,39,39,3,4]})")
    page.wait_for_function("document.querySelector('.pose-model__canvas').dataset.cadPitch==='8.00'")
    button('Disconnect').click()
    button('Connect USB').wait_for()
    commands=page.evaluate("window.testCommands")
    assert commands[-1]=="pose-stream off" and set(commands)=={"pose-stream on","pose-stream off"}
    assert page.evaluate("!!window.testClosed && !window.writes.length")
    print('PASS simulated Web Serial burst, independent hip fault, stale freeze, recovery and view-only disconnect')
    go('?mock')
    assert page.evaluate("window.testPort===navigator.serial && !!window.testPort")
    tab("posture")
    button('Connect USB').click()
    button('Disconnect').wait_for()
    page.evaluate("window.feedTimer=setInterval(()=>window.usbSample(),70)")
    calibrated(leftBendTargetDeg=6,rightBendTargetDeg=8)
    page.get_by_text("Cloud target —",exact=True).first.wait_for()
    calibrated(controlBootId=500,poseBootId=500,leftBendTargetDeg=6,rightBendTargetDeg=8)
    page.get_by_text("Cloud target 6.0°",exact=True).wait_for()
    page.get_by_text("Cloud target 8.0°",exact=True).wait_for()
    refresh(poseSafetyEpoch=3)
    page.get_by_text("Cloud target —",exact=True).first.wait_for()
    page.evaluate("clearInterval(window.feedTimer)")
    button('Disconnect').click()
    assert page.evaluate("!window.writes.length")
    print("PASS USB posture compares targets only to a fresh matching cloud session")
    page.add_init_script("""const canvasContext=HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext=function(name,...options){
          return name.includes('webgl') ? null : canvasContext.call(this,name,...options);
        };""")
    go('?mock')
    calibrated()
    page.wait_for_selector('.pose-model[data-render-state=fallback]')
    assert 'CAD view unavailable' in page.locator('.pose-model__fallback:visible').inner_text()
    page.locator('.sensor-details summary').click()
    assert '500 Hz' in page.locator('.op-metrics:visible').inner_text()
    assert button('Balance on').is_disabled() and page.evaluate('window.writes.length')==0
    show("CAD-unavailable",False)
    print('PASS WebGL fallback keeps sensor and safety readouts')
    page.add_init_script("""Object.defineProperty(window,'localStorage',{get(){throw new Error('storage restricted')}})""")
    go('')
    page.locator('.theme-toggle').click()
    assert page.locator('html').get_attribute('data-theme') == 'dark'
    assert page.locator('meta[name=theme-color]').get_attribute('content')=='#0e0f14'
    print('PASS storage-restricted login and dark browser theme')
    assert not errors, errors
    browser.close()
