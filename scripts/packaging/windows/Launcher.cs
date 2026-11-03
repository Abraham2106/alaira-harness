using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using System.Drawing;
using System.Reflection;

[assembly: AssemblyTitle("Alaira Harness")]
[assembly: AssemblyDescription("Inicia la interfaz web local de Alaira Harness")]
[assembly: AssemblyVersion("0.2.1.5")]
[assembly: AssemblyFileVersion("0.2.1.5")]

internal static class Launcher {
    const string MutexName = @"Local\DeepSeekHarnessLocal.App";
    const string OpenName = @"Local\DeepSeekHarnessLocal.Open";
    const string StopName = @"Local\DeepSeekHarnessLocal.Stop";
    static readonly string Root = AppDomain.CurrentDomain.BaseDirectory;
    static string Data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DeepSeekHarnessLocal");
    static readonly object LogLock = new object();
    static readonly ManualResetEvent Ready = new ManualResetEvent(false);
    static Process server;
    static string url;
    static int port;
    static bool stopping;

    [STAThread]
    static int Main(string[] args) {
        if (Array.IndexOf(args, "--stop") >= 0) { Signal(StopName); return 0; }
        bool first;
        using (var mutex = new Mutex(true, MutexName, out first)) {
            if (!first) { Signal(OpenName); return 0; }
            bool smoke = Array.IndexOf(args, "--self-test") >= 0;
            if (smoke) {
                var dataArg = Array.Find(args, item => item.StartsWith("--data-dir="));
                if (dataArg == null || !Path.IsPathRooted(dataArg.Substring(11))) throw new ArgumentException("Self-test requires an absolute --data-dir.");
                Data = Path.GetFullPath(dataArg.Substring(11));
            }
            Application.EnableVisualStyles();
            Directory.CreateDirectory(Data);
            try {
                Configure(smoke);
                StartServer();
                if (smoke) {
                    if (!Ready.WaitOne(180000) || url == null) throw new Exception("El servidor termino o no estuvo listo dentro de 180 segundos. Consulta server.log.");
                    var request = (HttpWebRequest)WebRequest.Create(url);
                    request.CookieContainer = new CookieContainer();
                    request.Timeout = 30000;
                    using (var response = (HttpWebResponse)request.GetResponse())
                    using (var reader = new StreamReader(response.GetResponseStream())) {
                        if (response.StatusCode != HttpStatusCode.OK || !reader.ReadToEnd().Contains("__DSH_BOOT__")) throw new Exception("La interfaz no devolvio el documento esperado.");
                    }
                    bool qvacReady = false;
                    string apiBody = "";
                    for (int attempt = 0; attempt < 75; attempt++) {
                        var api = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/api/alaira/local-models");
                        api.CookieContainer = request.CookieContainer;
                        api.Timeout = 15000;
                        using (var response = (HttpWebResponse)api.GetResponse())
                        using (var reader = new StreamReader(response.GetResponseStream())) apiBody = reader.ReadToEnd();
                        var state = new System.Web.Script.Serialization.JavaScriptSerializer().Deserialize<System.Collections.Generic.Dictionary<string, object>>(apiBody);
                        if (!state.ContainsKey("library") || !state.ContainsKey("hardware")) throw new Exception("Local model API is incomplete.");
                        foreach (var item in (System.Collections.IEnumerable)state["engines"]) {
                            var engine = (System.Collections.Generic.Dictionary<string, object>)item;
                            if ((string)engine["id"] == "qvac" && (bool)engine["available"]) qvacReady = true;
                        }
                        if (qvacReady) break;
                        Thread.Sleep(1000);
                    }
                    if (!qvacReady) throw new Exception("QVAC did not become available: " + apiBody);
                    File.WriteAllText(Path.Combine(Data, "self-test.txt"), "PASS: independent runtime, authenticated loopback UI, local model API and native QVAC worker\r\n");
                    return 0;
                }
                RunTray();
                return 0;
            } catch (Exception error) {
                File.WriteAllText(Path.Combine(Data, "last-error.txt"), error.ToString());
                if (!smoke) MessageBox.Show("No se pudo iniciar Harness.\n\n" + error.Message + "\n\nRegistros: " + Data, "Alaira Harness", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 1;
            } finally { StopServer(); }
        }
    }

    static void Signal(string name) {
        try { using (var handle = EventWaitHandle.OpenExisting(name)) handle.Set(); }
        catch (WaitHandleCannotBeOpenedException) { /* La app ya esta detenida. */ }
    }

    static void Configure(bool smoke) {
        var home = Path.Combine(Data, "home");
        Directory.CreateDirectory(home);
        // Copiar solo preferencias iniciales; las actualizaciones conservan los datos del usuario.
        var patch = Path.Combine(home, "cordis.patch.yml");
        if (!File.Exists(patch)) File.Copy(Path.Combine(Root, "defaults", "cordis.patch.yml"), patch);
        SeedLlamaEngine(home);
        var profile = Path.Combine(home, "profiles", "web");
        Directory.CreateDirectory(profile);
        var profilePatch = Path.Combine(profile, "cordis.patch.yml");
        if (!File.Exists(profilePatch)) File.Copy(Path.Combine(Root, "defaults", "web.patch.yml"), profilePatch);
        if (smoke) {
            var smokePatch = "\n- id: alaira-local-models\n  config:\n    dataDirectory: !!js process.env.DSH_HOME + '/alaira'\n    modelsRoot: !!js process.env.DSH_HOME + '/models'\n    ollamaBaseURL: http://127.0.0.1:11434\n    qvacContextWindow: 4096\n    qvacDevice: cpu\n    qvacProbeTimeoutMs: 60000\n    ollamaContextWindow: 4096\n";
            File.AppendAllText(patch, smokePatch);
            File.AppendAllText(profilePatch, smokePatch);
        }
        Directory.CreateDirectory(Path.Combine(Data, "workspace"));
    }

    static void SeedLlamaEngine(string home) {
        string source = Path.Combine(Root, "engines", "llama.cpp");
        string target = Path.Combine(home, "alaira", "engines", "llama.cpp");
        if (!Directory.Exists(source) || File.Exists(Path.Combine(target, "installed.json"))) return;
        Directory.CreateDirectory(target);
        foreach (string folder in Directory.GetDirectories(source, "*", SearchOption.AllDirectories)) Directory.CreateDirectory(Path.Combine(target, folder.Substring(source.Length + 1)));
        foreach (string file in Directory.GetFiles(source, "*", SearchOption.AllDirectories)) {
            if (Path.GetFileName(file) == "installed.json") continue;
            File.Copy(file, Path.Combine(target, file.Substring(source.Length + 1)), true);
        }
        File.Copy(Path.Combine(source, "installed.json"), Path.Combine(target, "installed.json"), false);
    }

    static void StartServer() {
        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start(); port = ((IPEndPoint)listener.LocalEndpoint).Port; listener.Stop();
        var info = new ProcessStartInfo(Path.Combine(Root, "node", "node.exe"));
        info.Arguments = "\"" + Path.Combine(Root, "runtime", "node_modules", "@deepseek-ai", "dsh", "lib", "bin.js") + "\" web --host 127.0.0.1 --port " + port + " --no-open";
        info.WorkingDirectory = Path.Combine(Data, "workspace");
        info.UseShellExecute = false;
        info.CreateNoWindow = true;
        // Native QVAC workers inherit stdin; a GUI launcher has no console handle.
        info.RedirectStandardInput = true;
        info.RedirectStandardOutput = true;
        info.RedirectStandardError = true;
        info.StandardOutputEncoding = Encoding.UTF8;
        info.StandardErrorEncoding = Encoding.UTF8;
        info.EnvironmentVariables["DSH_HOME"] = Path.Combine(Data, "home");
        info.EnvironmentVariables["DSH_WORKSPACE_ROOT"] = Path.Combine(Data, "workspace");
        info.EnvironmentVariables["DSH_PERMISSION_MODE"] = "workspace-write";
        info.EnvironmentVariables["DSH_TELEMETRY_MODE"] = "DISABLED";
        info.EnvironmentVariables["DSH_TELEMETRY_DISABLED"] = "1";
        info.EnvironmentVariables["QVAC_SDK_PATH"] = Path.Combine(Root, "qvac", "node_modules", "@qvac", "sdk");
        info.EnvironmentVariables["PATH"] = Path.Combine(Root, "node") + ";" + info.EnvironmentVariables["PATH"];
        var names = new System.Collections.Generic.List<string>();
        foreach (string name in info.EnvironmentVariables.Keys) if (Regex.IsMatch(name, "API_?KEY|AUTH_?TOKEN|ACCESS_?TOKEN|SECRET|PASSWORD|CREDENTIAL", RegexOptions.IgnoreCase)) names.Add(name);
        foreach (var name in names) info.EnvironmentVariables.Remove(name);
        File.WriteAllText(Path.Combine(Data, "server.log"), "Alaira Harness 0.2.1-rc.3\r\n");
        server = new Process { StartInfo = info, EnableRaisingEvents = true };
        server.OutputDataReceived += Output;
        server.ErrorDataReceived += Output;
        server.Exited += delegate { Ready.Set(); };
        server.Start(); server.BeginOutputReadLine(); server.BeginErrorReadLine();
    }

    static void Output(object sender, DataReceivedEventArgs e) {
        if (e.Data == null) return;
        lock (LogLock) File.AppendAllText(Path.Combine(Data, "server.log"), e.Data + Environment.NewLine);
        var match = Regex.Match(e.Data, @"http://127\.0\.0\.1:" + port + @"/\?token=[A-Za-z0-9_-]+");
        if (match.Success) { url = match.Value; Ready.Set(); }
    }

    static void Open() {
        if (url == null) return;
        var chrome = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Google\Chrome\Application\chrome.exe");
        if (File.Exists(chrome)) {
            Process.Start(new ProcessStartInfo(chrome, "--app=\"" + url + "\" --user-data-dir=\"" + Path.Combine(Data, "browser") + "\"") { UseShellExecute = false });
        } else Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
    }

    static void RunTray() {
        using (var open = new EventWaitHandle(false, EventResetMode.AutoReset, OpenName))
        using (var stop = new EventWaitHandle(false, EventResetMode.AutoReset, StopName))
        using (var tray = new NotifyIcon())
        using (var menu = new ContextMenuStrip())
        using (var timer = new System.Windows.Forms.Timer()) {
            menu.Items.Add("Abrir Alaira", null, delegate { Open(); });
            menu.Items.Add("Ver registros", null, delegate { Process.Start("explorer.exe", "\"" + Data + "\""); });
            menu.Items.Add("Detener y salir", null, delegate { Application.Exit(); });
            tray.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            tray.Text = "Alaira Harness: iniciando...";
            tray.ContextMenuStrip = menu; tray.Visible = true;
            tray.DoubleClick += delegate { Open(); };
            bool opened = false;
            var started = DateTime.UtcNow;
            timer.Interval = 500;
            timer.Tick += delegate {
                if (stop.WaitOne(0)) { Application.Exit(); return; }
                if (!opened && url != null) { opened = true; tray.Text = "Alaira Harness"; Open(); }
                if (open.WaitOne(0)) Open();
                if (!stopping && server.HasExited) { timer.Stop(); MessageBox.Show("El servidor se detuvo. Consulta los registros en:\n" + Data, "Alaira Harness"); Application.Exit(); }
                else if (!opened && (DateTime.UtcNow - started).TotalMinutes > 3) { timer.Stop(); MessageBox.Show("El inicio tarda mas de lo esperado. Consulta:\n" + Data, "Alaira Harness"); Application.Exit(); }
            };
            timer.Start(); Application.Run(); tray.Visible = false;
        }
    }

    static void StopServer() {
        stopping = true;
        if (server == null) return;
        try {
            if (!server.HasExited) {
                using (var kill = Process.Start(new ProcessStartInfo("taskkill.exe", "/PID " + server.Id + " /T /F") { UseShellExecute = false, CreateNoWindow = true })) kill.WaitForExit(15000);
                server.WaitForExit(15000);
            }
        } catch (InvalidOperationException) { /* El proceso propio termino durante el cierre. */ }
        finally { server.Dispose(); }
    }
}
