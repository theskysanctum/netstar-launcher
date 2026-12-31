# NetStar Shell's desktop right-click helper.
# Windows 11 draws Explorer's context menus in a host that travels with the taskbar window, and
# NetStar Shell keeps that window hidden, so the desktop's menu opens in the top left corner of the screen
# instead of where it was clicked. Until that is sorted out the desktop simply does not answer a right
# click: a low-level mouse hook drops right-button messages while the point is over the desktop.
# Reads "quit" on stdin to stop.

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
using System.Threading;

public static class NsDesktopClick
{
    private const int WH_MOUSE_LL = 14;
    private const int WM_RBUTTONDOWN = 0x0204;
    private const int WM_RBUTTONUP = 0x0205;
    private const int WM_RBUTTONDBLCLK = 0x0206;
    private const uint PM_REMOVE = 1;

    private delegate IntPtr HookProc(int code, IntPtr wParam, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)]
    private struct POINT
    {
        public int x;
        public int y;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MSLLHOOKSTRUCT
    {
        public POINT pt;
        public uint mouseData;
        public uint flags;
        public uint time;
        public IntPtr extraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MSG
    {
        public IntPtr hwnd;
        public uint message;
        public IntPtr wParam;
        public IntPtr lParam;
        public uint time;
        public int x;
        public int y;
        public uint lPrivate;
    }

    [DllImport("user32.dll")] private static extern IntPtr SetWindowsHookEx(int idHook, HookProc proc, IntPtr hMod, uint threadId);
    [DllImport("user32.dll")] private static extern bool UnhookWindowsHookEx(IntPtr hook);
    [DllImport("user32.dll")] private static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] private static extern IntPtr WindowFromPoint(POINT point);
    [DllImport("user32.dll")] private static extern IntPtr GetParent(IntPtr hWnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr hWnd, StringBuilder name, int count);
    [DllImport("kernel32.dll")] private static extern IntPtr GetModuleHandle(string name);
    [DllImport("user32.dll")] private static extern bool PeekMessage(out MSG msg, IntPtr hWnd, uint min, uint max, uint remove);
    [DllImport("user32.dll")] private static extern bool TranslateMessage(ref MSG msg);
    [DllImport("user32.dll")] private static extern IntPtr DispatchMessage(ref MSG msg);

    private static HookProc proc; // held so the delegate is not collected while the hook lives
    private static IntPtr hook = IntPtr.Zero;
    private static Thread thread;
    private static volatile bool running;

    public static void Start()
    {
        if (running) return;
        running = true;
        thread = new Thread(Loop);
        thread.IsBackground = true;
        thread.Start();
    }

    public static void Stop()
    {
        running = false;
    }

    private static void Loop()
    {
        proc = Callback;
        hook = SetWindowsHookEx(WH_MOUSE_LL, proc, GetModuleHandle(null), 0);
        if (hook == IntPtr.Zero)
        {
            Console.Out.WriteLine("error");
            Console.Out.Flush();
            return;
        }
        Console.Out.WriteLine("ready");
        Console.Out.Flush();

        // A low-level hook is delivered on the thread that installed it, so that thread has to pump
        // messages for as long as the hook lives.
        while (running)
        {
            MSG msg;
            if (PeekMessage(out msg, IntPtr.Zero, 0, 0, PM_REMOVE))
            {
                TranslateMessage(ref msg);
                DispatchMessage(ref msg);
            }
            else
            {
                Thread.Sleep(10);
            }
        }
        UnhookWindowsHookEx(hook);
        hook = IntPtr.Zero;
    }

    // The desktop is whatever sits under Progman or WorkerW: the icon list, the folder view, or the
    // window itself, depending on the Windows build.
    private static bool OnDesktop(POINT pt)
    {
        IntPtr window = WindowFromPoint(pt);
        for (int depth = 0; window != IntPtr.Zero && depth < 8; depth++)
        {
            StringBuilder name = new StringBuilder(64);
            if (GetClassName(window, name, name.Capacity) > 0)
            {
                string cls = name.ToString();
                if (cls == "Progman" || cls == "WorkerW") return true;
            }
            window = GetParent(window);
        }
        return false;
    }

    private static IntPtr Callback(int code, IntPtr wParam, IntPtr lParam)
    {
        if (code < 0) return CallNextHookEx(hook, code, wParam, lParam);
        int message = wParam.ToInt32();
        if (message == WM_RBUTTONDOWN || message == WM_RBUTTONUP || message == WM_RBUTTONDBLCLK)
        {
            MSLLHOOKSTRUCT data = (MSLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(MSLLHOOKSTRUCT));
            if (OnDesktop(data.pt)) return (IntPtr)1;
        }
        return CallNextHookEx(hook, code, wParam, lParam);
    }
}
'@

[NsDesktopClick]::Start()

$stdin = [Console]::In

while ($true) {
    $line = $stdin.ReadLine()
    if ($null -eq $line -or $line.Trim() -eq 'quit') {
        [NsDesktopClick]::Stop()
        break
    }
}
