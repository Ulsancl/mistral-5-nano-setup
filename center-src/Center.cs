using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;
using System.Windows.Threading;
using Path=System.IO.Path;
using App=System.Windows.Application;
[assembly:AssemblyTitle("미스트랄 제어센터")]
[assembly:AssemblyProduct("Mistral 5 Nano Local")]
[assembly:AssemblyVersion("1.0.0.0")]

public sealed class Status {
 public string service {get;set;}
 public string model {get;set;}
 public bool ready {get;set;}
 public int active {get;set;}
 public string center {get;set;}
 public string centerProfile {get;set;}
 public int centerPid {get;set;}
 public string centerInstance {get;set;}
 public int context {get;set;}
 public int configuredCache {get;set;}
 public int configuredSlots {get;set;}
 public string mode {get;set;}
 public bool codeReady {get;set;}
 public bool plus {get;set;}
 public bool ok {get;set;}
 public string error {get;set;}
 public double loadSeconds {get;set;}
 public bool foreign;
 public bool owned;
 public bool valid {get{return service=="nano-workbench-1" && model=="mistral-5-nano-local";}}
}

public static class Center {
 const int Port=18284;
 const string Url="http://127.0.0.1:18284/";
 const string HubId="mistral-nano-center-v1";
 static readonly string Home=Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
 static readonly string BaseDir=Directory.GetParent(Home).FullName;
 static readonly string Python=Path.Combine(BaseDir,@"py\python.exe");
 static readonly string TurboPath=Path.Combine(BaseDir,@"native\gufo-turbo.exe");
 static readonly string Script=Path.Combine(Home,"host_code.py");
 static readonly string ReportPath=Path.Combine(Home,"Turbo-104만.html");
 static int Session(){
    using(var p=Process.GetCurrentProcess())return p.SessionId;
 }
 static readonly int CurrentSession=Session();
 static Window win;
 static DispatcherTimer poll;
 static Process child;
 static bool polling=false, opening=false, stopping=false, pendingBrowser=false, closed=false, changing=false;
 static string selected="plus", suggested="plus", startError="", token="";
 static bool installed=false,verified=false;
 static DateTime started, stopAt, noticeEnd;
 static Status last;
 static string note="";
 static bool Running{get{return last!=null&&last.valid;}}
 static T W<T>(string s) where T:class{return (T)win.FindName(s);}
 static void Show(string id,bool on){W<UIElement>(id).Visibility=on?Visibility.Visible:Visibility.Collapsed;}
 static void Text(string id,string s){W<TextBlock>(id).Text=s;}
 static SolidColorBrush ColorOf(string hex){var b=new SolidColorBrush((Color)ColorConverter.ConvertFromString(hex));b.Freeze();return b;}
 static void Draw(){
   var scene=W<Canvas>("Landscape");
   var clip=new RectangleGeometry(new Rect(405,51,389,145));scene.Clip=clip;
   Action<double,double,double,double,Brush> block=(x,y,w,h,c)=>{
     var r=new Rectangle{Width=w,Height=h,Fill=c};
     Canvas.SetLeft(r,x);Canvas.SetTop(r,y);scene.Children.Add(r);
   };
   var light=new RadialGradientBrush(Color.FromArgb(140,117,55,35),Color.FromArgb(0,105,48,40));
   block(417,6,450,268,light);
   var star=ColorOf("#D8A36F");var dark=ColorOf("#647084");
   int[,] sky={{477,95},{505,147},{562,85},{607,62},{687,79},{718,115},{752,71},{778,98},{560,120},{511,63},{723,65},{457,140},{583,102},{693,99}};
   for(int i=0;i<sky.GetLength(0);i++)block(sky[i,0],sky[i,1],i%4==1?3:2,i%4==1?3:2,i%4==1?star:dark);
   string[] suns={"#FFDA80","#FFD072","#FFC562","#FFBB53","#FFAB48","#FFA041","#FF9135","#FA802F","#F67028","#EB5924","#D74824"};
   for(int j=0;j<11;j++){
      int radius=(int)Math.Round(Math.Sqrt(121-Math.Pow(2*j-10,2))*.55)*6;
      block(639-radius,70+j*6,radius*2,j>6?4:6,ColorOf(suns[j]));
   }
   Action<string,int[]> ridge=(hex,levels)=>{
      var path=new StreamGeometry();
      using(var g=path.Open()){
        g.BeginFigure(new Point(405,197),true,true);
        for(int i=0;i<levels.Length-1;i++){
          int x=levels[i],y=levels[i+1];
          g.LineTo(new Point(x,y),true,false);
          g.LineTo(new Point(i+2<levels.Length?levels[i+2]:794,y),true,false);i++;
        }
        g.LineTo(new Point(794,197),true,false);
      }
      path.Freeze();scene.Children.Add(new System.Windows.Shapes.Path{Fill=ColorOf(hex),Data=path});
   };
   ridge("#A9482E",new[]{405,196,468,182,490,170,510,157,525,149,540,135,555,124,570,133,584,142,597,149,613,158,630,151,643,141,660,129,679,115,693,124,707,135,724,148,752,151,772,136});
   ridge("#F17B2F",new[]{405,196,505,191,520,170,540,157,558,139,572,127,585,117,598,108,608,118,621,126,634,138,649,151,665,163,682,154,695,148,709,133,721,123,735,113,746,102,762,94,777,103,790,113});
   ridge("#BC4828",new[]{405,196,519,196,538,181,556,179,571,170,589,151,605,139,618,150,633,162,655,171,675,162,689,149,703,141,720,135,738,122,753,130,772,115,787,125});
   ridge("#602F32",new[]{405,196,480,183,500,174,519,181,532,171,545,155,560,149,576,155,595,164,610,172,623,180,644,174,667,166,683,157,705,150,723,143,746,161,767,152,780,145});
   ridge("#243042",new[]{405,195,454,186,484,178,515,181,538,164,552,171,579,178,612,184,645,189,693,179,720,167,738,155,757,142,776,137,788,127});
   ridge("#182433",new[]{405,190,445,186,480,190,512,179,539,186,570,190,675,190,712,182,731,172,763,163,782,152});
   var fade=new LinearGradientBrush(Color.FromRgb(17,28,41),Color.FromArgb(0,17,28,41),0);
   block(405,51,119,145,fade);
 }
 static void Notice(string msg){
   note=msg;noticeEnd=DateTime.UtcNow.AddSeconds(4);Display();
 }
 static void Launch(string thing){
   try{using(var external=Process.Start(new ProcessStartInfo(thing){UseShellExecute=true})){} }
   catch{Notice("열지 못했습니다. 기본 앱 연결을 확인하세요.");}
 }
 static bool IsOwnHost(Status s){
   if(!s.valid||s.center!=HubId||s.centerPid<1||String.IsNullOrEmpty(s.centerInstance)||s.centerInstance.Length!=32)return false;
   try{
     using(var p=Process.GetProcessById(s.centerPid))
       return !p.HasExited && p.SessionId==CurrentSession &&
        String.Equals(Path.GetFullPath(p.MainModule.FileName),Path.GetFullPath(Python),StringComparison.OrdinalIgnoreCase);
   }catch{return false;}
 }
 static Status Request(string operation,string instance){
   var q=(HttpWebRequest)WebRequest.Create(Url+"lab/"+operation);
   q.Proxy=null;q.AllowAutoRedirect=false;q.Timeout=2100;q.ReadWriteTimeout=2100;q.KeepAlive=false;
   if(instance!=null){
      q.Method="POST";q.ContentType="application/json";q.Headers["X-Nano-Local"]="1";q.Headers["X-Center-Instance"]=instance;q.ContentLength=0;
   }
   using(var r=(HttpWebResponse)q.GetResponse())
   using(var reader=new StreamReader(r.GetResponseStream(),Encoding.UTF8)){
      char[] a=new char[16384];int k=reader.ReadBlock(a,0,a.Length);
      if(k==a.Length)throw new IOException();
      return new JavaScriptSerializer().Deserialize<Status>(new string(a,0,k));
   }
 }
 static Status Probe(){
   try{
     bool exists=false;
     foreach(var ep in IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpListeners())
        if(ep.Port==Port && (ep.Address.Equals(IPAddress.Loopback)||ep.Address.Equals(IPAddress.Any))) {exists=true;break;}
     if(!exists)return null;
   }catch{}
   try{
      var s=Request("status",null);
      if(s==null||!s.valid)return new Status{foreign=true};
      s.owned=IsOwnHost(s);return s;
   }catch(WebException e){
      return e.Status==WebExceptionStatus.ConnectFailure?null:new Status{foreign=true};
   }catch{return new Status{foreign=true};}
 }
 static string ActiveKey(Status s){
    if(s.owned)return s.centerProfile;
    if(s.configuredSlots>1)return "batch";
    if(s.context==1048576)return "long";
    return "plus";
 }
 static string EngineName(string s){
   return (s=="turbo"||s=="turbolong")?"Turbo":s=="batch"?"HIP 일반판":"Plus";
 }
 static bool IsLive(Process p){try{return p!=null&&!p.HasExited;}catch{return false;}}
 static string Profile(){
    return W<RadioButton>("Batch").IsChecked==true?"batch":
      W<RadioButton>("Long").IsChecked==true?(selected=="turbo"?"turbolong":"long"):selected;
 }
 static void Set(string profile){
   changing=true;
   if(profile!="batch")selected=profile=="turbolong"||profile=="turbo"?"turbo":"plus";
   W<RadioButton>("Turbo").IsChecked=selected=="turbo";
   W<RadioButton>("Plus").IsChecked=selected=="plus";
   W<RadioButton>(profile=="batch"?"Batch":(profile=="long"||profile=="turbolong")?"Long":"Talk").IsChecked=true;
   changing=false;
 }
 static void OnChoice(object sender,RoutedEventArgs e){
   if(changing||win==null)return;
   if(sender==W<RadioButton>("Turbo"))selected="turbo";
   if(sender==W<RadioButton>("Plus"))selected="plus";
   startError="";note="";Display();
 }
 static string Short(string x){return String.IsNullOrEmpty(x)?"":x.Length<83?x:x.Substring(0,80)+"…";}

 static bool checkedOnce;
 static void Display(){
   if(win==null||closed)return;
   bool exists=Running;
   bool foreign=last!=null&&last.foreign;
   bool busy=exists&&last.active>0;
   bool error=exists&&!String.IsNullOrEmpty(last.error);
   bool loading=exists&&!error&&!last.ready;
   bool lockMode=exists||opening||stopping||!checkedOnce;
   string key=exists?ActiveKey(last):Profile();
   bool fixedEngine=key=="batch"||!installed||(exists&&!last.owned);
   Show("Fixed",fixedEngine);Show("TogglePanel",!fixedEngine);
   string engine=exists&&!last.owned?(last.plus?"Plus":"HIP 일반판"):EngineName(key);
   if(exists&&last.mode=="vision")engine="Vulkan";
   Text("Fixed",engine);
   foreach(string n in new[]{"Talk","Long","Batch","Plus","Turbo","Reset"})W<UIElement>(n).IsEnabled=!lockMode;
   W<RadioButton>("Turbo").IsEnabled=installed&&!lockMode;
   Text("Cache",exists?(last.configuredCache==0?"꺼짐":(last.configuredCache/1024.0).ToString("0.##")+" GiB"):(key=="long"||key=="turbolong")?"자동 · 최대 14 GiB":"8 GiB");
   string state="실행 대기",color="#A6B7C8";
   string runtime="로컬 실행  ·  "+engine;
   string hint=key=="turbolong"?"Turbo로 최대 1,048,576토큰을 처리합니다. 입력이 길수록 첫 응답이 늦어집니다.":key=="long"?"큰 문서를 읽을 수 있게 메모리 여유에 맞춰 캐시를 설정합니다.":
         key=="batch"?"여러 대화를 동시에 진행합니다. 한 건씩 답할 때는 일반 대화가 빠릅니다.":
         key=="turbo"?"Turbo는 GPU 연산과 대화 캐시 전송을 최적화했습니다.":
         "Plus는 기존에 사용하던 HIP 엔진과 MTP를 함께 씁니다.";
   string sub="출력은 남은 문맥까지 가능합니다. 모델을 시작하면 이 PC에서만 연결됩니다.";
   if(!checkedOnce){state="확인 중";hint="기존 서버를 확인하고 있습니다.";sub="";}
   else if(stopping){state="종료 중";color="#FBB658";hint="서버를 종료하고 GPU 메모리를 반환하는 중입니다.";sub="";}
   else if(opening){state="시작 중";color="#FFAD5C";hint="로컬 서버를 시작하고 있습니다.";sub="모델 파일과 실행 환경을 확인 중입니다.";}
   else if(foreign){state="연결 확인";color="#FF8266";hint="로컬 포트 18284에 연결할 수 없습니다.";sub="다른 서버의 상태를 확인해 주세요. 다른 프로그램은 종료하지 않습니다.";}
   else if(exists){
     if(error){state="시작 오류";color="#FF8266";hint=Short(last.error);sub=last.owned?"서버를 종료한 뒤 다른 엔진을 선택할 수 있습니다.":"먼저 실행한 창에서 상태를 확인하세요.";}
     else if(loading){state="모델 준비 중";color="#FFAD5C";hint="모델을 읽고 있습니다. 채팅창에서 질문을 미리 작성할 수 있습니다.";sub="준비가 끝나면 상태가 자동으로 바뀝니다.";}
     else{
       state=busy?"처리 중":"실행 중";color="#6DDDAC";
       hint=busy?("요청 "+last.active+"개를 처리 중입니다. 완료 후 서버를 종료할 수 있습니다."):"모델이 준비됐습니다. 채팅과 로컬 API를 사용할 수 있습니다.";
       runtime=engine+"  ·  "+last.context.ToString("N0")+"토큰  ·  준비 "+last.loadSeconds.ToString("0.0")+"초";
       sub="이 창을 닫아도 모델은 유지됩니다. 모드를 바꾸려면 서버를 먼저 종료하세요.";
     }
     if(!last.owned)sub="기존 실행기로 시작된 서버입니다. 종료와 설정 변경은 기존 창에서 진행하세요.";
   }else if(startError.Length>0){
     state="시작 확인";color="#FF8266";hint=Short(startError);sub="모델 파일과 로그를 확인한 뒤 다시 시작하세요.";
   }
   if(DateTime.UtcNow<noticeEnd&&note.Length>0)hint=note;
   Text("Live",state);Text("Runtime",runtime);Text("Hint",hint);Text("Sub",sub);
   W<Ellipse>("Light").Fill=ColorOf(color);
   W<TextBlock>("Hint").Foreground=ColorOf(foreign||error||(!exists&&startError.Length>0)?"#A63218":"#172637");
   W<UIElement>("Busy").Visibility=opening||stopping||loading?Visibility.Visible:Visibility.Hidden;
   var s=W<Button>("Server");
   s.Content=stopping?"종료 중…":exists?(last.owned?"서버 종료":"외부 실행 중"):"서버만 시작";
   s.Foreground=ColorOf(exists&&last.owned?"#B3371C":"#273A4A");
   s.IsEnabled=checkedOnce&&!foreign&&!stopping&&!opening&&(!exists||(last.owned&&!busy));
   Text("ChatLabel",stopping?"서버 종료 중…":opening?"시작 중…":exists?"채팅 열기":"시작하고 채팅 열기");
   W<Button>("Chat").IsEnabled=checkedOnce&&!error&&!foreign&&!stopping&&!opening;
   foreach(var name in new[]{"Browse","Project","Auto","Terminal"})W<UIElement>(name).IsEnabled=checkedOnce&&!queued&&!opening&&!stopping&&!foreign;
   W<Button>("Terminal").Content=queued?"모델 준비 중…":"터미널 시작";
   if(queued)Text("Hint","Turbo · 104만 · HIGH 준비 후 선택한 폴더에서 터미널을 엽니다.");
   Show("Play",!stopping&&!opening);
 }
 static bool OtherEngine(){
    // Detect other inference engines only, never read window titles, user text or browser tabs.
    foreach(string image in new[]{"gufo","gufo-turbo","gufo-plus","gufo-advanced","llama-server"}){
       foreach(var p in Process.GetProcessesByName(image)){
          using(p){if(IsLive(p))return true;}
       }
    }
    return false;
 }
 static async void Refresh(){
   if(polling||closed)return;
   polling=true;
   try{
      var s=await Task.Run(()=>Probe());if(closed)return;
      bool previouslyOurs=Running&&last.owned;
      bool wasLive=Running;
      checkedOnce=true;
      if(stopping){
         if(s==null&&!IsLive(child)){stopping=false;startError="";Set(suggested);}
         else if((DateTime.UtcNow-stopAt).TotalSeconds>38){stopping=false;Notice("종료 상태를 확인하세요. 다른 프로세스를 강제 종료하지 않습니다.");}
      }
      if(opening){
         if(s!=null&&s.valid){
           opening=false;
           if(!s.owned || child==null || child.Id!=s.centerPid)pendingBrowser=false;
         }else if(!IsLive(child)||(DateTime.UtcNow-started).TotalSeconds>16){
            opening=false;pendingBrowser=false;startError="서버가 응답하지 않습니다. 로그를 확인해 주세요.";
         }else if(s!=null&&s.foreign){s=null;}
      }
      if(s!=null&&s.valid){
         token=s.centerInstance??"";
         if(!wasLive||Profile()!=ActiveKey(s))Set(ActiveKey(s));
         startError="";
      }else if(s==null&&previouslyOurs&&!opening&&!stopping){
          Set(suggested);
      }
      last=s;
      if(queued&&!opening){
        if(!Running||!String.IsNullOrEmpty(last.error))queued=false;
        else if(last.ready)LaunchCode();
      }
      Display();
      if(pendingBrowser&&Running&&!opening&&!stopping&&last.owned){
         pendingBrowser=false;if(String.IsNullOrEmpty(last.error))Launch(Url);
      }
   }catch{if(!closed)Notice("서버 상태를 다시 확인하는 중입니다.");}
   finally{
     polling=false;
     if(!closed&&poll!=null)poll.Interval=TimeSpan.FromMilliseconds(opening||stopping||(Running&&!last.ready&&String.IsNullOrEmpty(last.error))?380:1600);
   }
 }
 static bool action;
 static async void Operate(bool chat,bool forCode=false){
   if(action||opening||stopping||closed)return;
   action=true;
   var expected=token;bool wasLive=Running;
   try{
     var status=await Task.Run(()=>Probe());if(closed)return;
     if(status!=null&&status.foreign){last=status;Display();return;}
     if(status!=null&&status.valid){
        last=status;Set(ActiveKey(status));Display();
        if(forCode){Refresh();return;}
        if(chat){Launch(Url);return;}
        if(!wasLive||!status.owned||expected!=status.centerInstance){Notice("기존 서버가 실행 중입니다.");return;}
        if(status.active>0){Notice("응답이 끝나면 서버를 종료할 수 있습니다.");return;}
        stopping=true;stopAt=DateTime.UtcNow;Display();
        if(child==null||!IsLive(child))try{child=Process.GetProcessById(status.centerPid);}catch{}
        try{
           var reply=await Task.Run(()=>Request("center-stop",status.centerInstance));
           if(!reply.ok)throw new IOException();
        }catch{stopping=false;Notice("요청을 처리 중이거나 서버가 바뀌었습니다. 상태를 다시 확인하세요.");}
        Refresh();return;
     }
     if(wasLive||Running){last=null;Display();Notice("서버가 종료됐습니다.");return;}
     if(!File.Exists(Python)||!File.Exists(Script)){startError="제어센터에 필요한 실행 파일이 없습니다.";Display();return;}
     if(IsLive(child)||OtherEngine()){
       startError="다른 로컬 모델이 실행 중입니다. 해당 모델을 먼저 종료해 주세요.";Display();return;
     }
     string cmd=Profile();if((cmd=="turbo"||cmd=="turbolong")&&!installed){Set("plus");Notice("Turbo를 사용할 수 없어 Plus를 선택했습니다.");return;}
     startError="";note="";pendingBrowser=chat;opening=true;started=DateTime.UtcNow;
     Display();
     var start=new ProcessStartInfo(Python,"-I -B -S -u -X utf8 \""+Script+"\" "+cmd);
     start.WorkingDirectory=Home;start.UseShellExecute=false;start.CreateNoWindow=true;
     start.WindowStyle=ProcessWindowStyle.Hidden;
     if(child!=null)child.Dispose();
     child=Process.Start(start);
     if(child==null)throw new IOException();
     poll.Interval=TimeSpan.FromMilliseconds(250);
     Refresh();
   }catch(Exception e){
      opening=false;pendingBrowser=false;startError="실행 실패 · "+e.Message;Display();
   }finally{action=false;if(forCode&&!opening&&!Running){queued=false;Display();}}
 }
 static string[] Info() {
    return new []{
      suggested=="turbolong"?"긴 문서 · Turbo 기본":"일반 대화 기본",
      "긴 문서는 1,048,576토큰, 일반 대화는 131,072토큰입니다. 두 모드 모두 Turbo와 Plus를 선택할 수 있습니다. 동시 처리는 기존 HIP 엔진을 사용합니다.",
      "코딩 터미널 · HIGH",
      "작업 폴더를 고른 뒤 터미널 시작을 누르세요. 전체 자동 승인은 열린 세션에서 계속 적용됩니다. 작업 폴더 밖에도 접근할 수 있으니 신뢰하는 프로젝트에서만 켜세요.",
      "시작하고 채팅 열기",
      "기본 브라우저에 채팅을 엽니다. 모델을 읽는 동안에도 질문을 작성할 수 있습니다. 기존 대화는 그 대화를 연 탭에 남습니다.",
      "서버만 시작",
      "채팅창 없이 API를 사용합니다. 모델 ID는 mistral-5-nano-local입니다. API 주소 옆 복사 버튼을 누르세요.",
      "종료와 전환",
      "창을 닫아도 서버는 유지됩니다. 서버 종료로 메모리를 반환하세요. 다른 엔진으로 바꿀 때는 대화를 먼저 내보내세요."
    };
 }
 static void Help(){
    var msg=Info();var content=new StackPanel{Margin=new Thickness(25,15,25,20)};
    for(int j=0;j<msg.Length;j++)content.Children.Add(new TextBlock{Text=msg[j],TextWrapping=TextWrapping.Wrap,FontSize=j%2==0?15:14,FontWeight=j%2==0?FontWeights.Bold:FontWeights.Normal,Foreground=ColorOf(j%2==0?"#1A2A3B":"#465669"),Margin=new Thickness(0,j%2==0?15:5,0,0)});
    var btn=new Button{Content="닫기",IsCancel=true,IsDefault=true,Width=92,Height=34,HorizontalAlignment=HorizontalAlignment.Right,Margin=new Thickness(0,18,0,0)};
    content.Children.Add(btn);
    var dialog=new Window{Title="미스트랄 제어센터 사용법",Content=new ScrollViewer{Content=content,VerticalScrollBarVisibility=ScrollBarVisibility.Auto},Owner=win,FontFamily=win.FontFamily,ResizeMode=ResizeMode.NoResize,ShowInTaskbar=false,Width=Math.Min(490,SystemParameters.WorkArea.Width*.95),SizeToContent=SizeToContent.Height,MaxHeight=SystemParameters.WorkArea.Height*.92,WindowStartupLocation=WindowStartupLocation.CenterOwner};
    btn.Click+=(o,e)=>dialog.Close();dialog.ShowDialog();
 }
 static bool queued=false;
 static string folder="", approval="";
 static readonly string ProjectFile=Path.Combine(Home,"last-project.txt");
 static readonly string Node=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),@"AtomicChat-Qwen4\agent\bin\node.exe");
 static void Browse(){
    using(var dialog=new System.Windows.Forms.FolderBrowserDialog()){
      dialog.Description="M5가 작업할 폴더를 선택하세요";
      dialog.SelectedPath=W<TextBox>("Project").Text;
      if(dialog.ShowDialog()==System.Windows.Forms.DialogResult.OK)W<TextBox>("Project").Text=dialog.SelectedPath;
    }
 }
 static void StartCode(){
    if(queued||action||opening||stopping)return;
    try{
      string path=W<TextBox>("Project").Text.Trim().Trim('"');
      if(!Path.IsPathRooted(path)||!Directory.Exists(path)){Notice("사용할 작업 폴더를 선택하세요.");return;}
      folder=Path.GetFullPath(path);
      approval=W<CheckBox>("Auto").IsChecked==true?"yolo":"default";
      if(!File.Exists(Node)||!File.Exists(Path.Combine(Home,@"code\start.cjs"))){Notice("Qwen Code 설치 위치를 확인하세요.");return;}
      if(Running&&(!last.owned||!last.codeReady||last.centerProfile!="turbolong"||last.mode!="fast")){
        Notice("현재 서버를 종료한 뒤 터미널을 시작하세요. 긴 문서 Turbo로 실행됩니다.");return;
      }
      W<CheckBox>("Auto").IsChecked=false;
      queued=true;
      if(!Running){Set("turbolong");Operate(false,true);}else Refresh();
      Display();
    }catch(Exception e){queued=false;Notice(Short(e.Message));}
 }
 static void LaunchCode(){
    queued=false;
    if(!last.owned||!last.codeReady||last.centerProfile!="turbolong"||last.mode!="fast"||last.context!=1048576){Notice("긴 문서 Turbo 서버를 확인하세요.");return;}
    try{
      File.WriteAllText(ProjectFile,folder,Encoding.UTF8);
      var p=new ProcessStartInfo(Node,"\""+Path.Combine(Home,@"code\start.cjs")+"\" "+approval);
      p.WorkingDirectory=folder;p.UseShellExecute=true;p.WindowStyle=ProcessWindowStyle.Normal;
      using(var proc=Process.Start(p)){}
      Notice(approval=="yolo"?"전체 자동 승인 터미널을 열었습니다.":"일반 승인 터미널을 열었습니다.");
    }catch(Exception e){Notice("터미널 시작 실패 · "+Short(e.Message));}
 }
 static void Wire(){
    var tb=W<TextBox>("Project");
    try{if(File.Exists(ProjectFile))tb.Text=File.ReadAllText(ProjectFile,Encoding.UTF8);}catch{}
    tb.TextChanged+=(o,e)=>W<CheckBox>("Auto").IsChecked=false;
    W<Button>("Browse").Click+=(o,e)=>Browse();
    W<Button>("Terminal").Click+=(o,e)=>StartCode();

    W<Button>("Exit").Click+=(o,e)=>win.Close();
    W<Button>("Minimize").Click+=(o,e)=>win.WindowState=WindowState.Minimized;
    W<Border>("TitleBar").MouseLeftButtonDown+=(o,e)=>{if(e.LeftButton==MouseButtonState.Pressed)win.DragMove();};
    W<Button>("Copy").Click+=(o,e)=>{try{Clipboard.SetText(Url+"v1");Notice("로컬 API 주소를 복사했습니다.");}catch{Notice("클립보드를 사용할 수 없습니다.");}};
    W<Button>("Help").Click+=(o,e)=>Help();
    W<Button>("Log").Click+=(o,e)=>Launch(Path.Combine(BaseDir,"logs"));
    W<Button>("Report").Click+=(o,e)=>Launch(ReportPath);
    W<Button>("Reset").Click+=(o,e)=>{startError="";Set(suggested);Notice("기본 설정을 선택했습니다.");};
    foreach(var k in new[]{"Talk","Long","Batch","Turbo","Plus"})W<RadioButton>(k).Checked+=OnChoice;
    W<Button>("Chat").Click+=(o,e)=>Operate(true);
    W<Button>("Server").Click+=(o,e)=>Operate(false);
    win.Closed+=(o,e)=>{closed=true;if(poll!=null)poll.Stop();if(child!=null)child.Dispose();};
 }
 static void Init(){
    using(var s=Assembly.GetExecutingAssembly().GetManifestResourceStream("center.xaml"))win=(Window)XamlReader.Load(s);
    using(var s=Assembly.GetExecutingAssembly().GetManifestResourceStream("center.ico"))
       win.Icon=BitmapFrame.Create(s,BitmapCreateOptions.PreservePixelFormat,BitmapCacheOption.OnLoad);
    var area=SystemParameters.WorkArea;
    var scale=Math.Min(1.0,Math.Min((area.Width-12)/796.0,(area.Height-12)/774.0));
    win.Width=Math.Floor(796*scale);win.Height=Math.Floor(774*scale);
    Draw();Wire();
    installed=File.Exists(TurboPath);
    verified=File.Exists(Path.Combine(Home,"primary-turbo.flag"));
    suggested=installed&&verified?(File.Exists(Path.Combine(Home,"long-tested.flag"))?"turbolong":"turbo"):"plus";
    W<RadioButton>("Turbo").Content=suggested!="plus"?"Turbo  ·  기본":"Turbo";
    W<RadioButton>("Plus").Content=suggested=="plus"?"Plus  ·  기본":"Plus";
    Set(suggested);Display();
 }
 static EventWaitHandle bring;
 static void Restore(){
    if(closed)return;
    if(win.WindowState==WindowState.Minimized)win.WindowState=WindowState.Normal;
    win.Activate();
 }
 [STAThread]
 public static int Main(string[] args){
   try{
     bool own=false;
     using(var once=new Mutex(true,@"Local\MistralNanoWorkstation.Main.18284",out own)){
#if RENDER
       new App();Init();checkedOnce=true;installed=true;verified=true;suggested="turbolong";Set("turbolong");
       W<RadioButton>("Turbo").Content="Turbo  ·  기본";W<RadioButton>("Plus").Content="Plus";
       for(int n=0;n<3;n++){
        if(n==1){last=new Status{service="nano-workbench-1",model="mistral-5-nano-local",centerProfile="turbolong",owned=true,context=1048576,configuredCache=14336,ready=true,loadSeconds=21.1};}
        if(n==2){last=null;Set("turbo");}
        Display();
        var part=(FrameworkElement)win.Content;
        var dim=new Size(796,774);part.Measure(dim);part.Arrange(new Rect(dim));part.UpdateLayout();
        var bmp=new RenderTargetBitmap(796,774,96,96,PixelFormats.Pbgra32);bmp.Render(part);
        var enc=new PngBitmapEncoder();enc.Frames.Add(BitmapFrame.Create(bmp));
        using(var stream=File.Create("Layout-"+n+".png"))enc.Save(stream);
       }
       return 0;
#else
       using(bring=new EventWaitHandle(false,EventResetMode.AutoReset,@"Local\MistralNanoWorkstation.Show.18284")){
         if(!own){bring.Set();return 0;}
         var app=new App();Init();
         var hold=ThreadPool.RegisterWaitForSingleObject(bring,(a,b)=>{if(!closed)app.Dispatcher.BeginInvoke(new Action(Restore));},null,Timeout.Infinite,false);
         poll=new DispatcherTimer{Interval=TimeSpan.FromMilliseconds(500)};
         poll.Tick+=(o,e)=>Refresh();
         win.Loaded+=(o,e)=>{poll.Start();Refresh();};
         int ret=app.Run(win);hold.Unregister(null);return ret;
       }
#endif
     }
   }catch(Exception e){
#if RENDER
     Console.Error.WriteLine(e.ToString());
#else
     try{File.WriteAllText(Path.Combine(Home,"center-error.log"),e.ToString(),Encoding.UTF8);}catch{}
     MessageBox.Show("제어센터를 열 수 없습니다. "+e.Message,"미스트랄 제어센터",MessageBoxButton.OK,MessageBoxImage.Warning);
#endif
     return 1;
   }
 }
}
