# NetStar Shell's Windows-key helper.
# A low-level keyboard hook that keeps the bare Windows key for NetStar Shell and prints "win" when it is
# tapped. Win+<key> combinations still reach Windows: when another key arrives while Windows is held
# down, the Windows press is replayed to the system so the combination works as usual.
# Reads "quit" on stdin to stop.

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Threading;

public static class NsWinKey
{
    private const int WH_KEYBOARD_LL = 13;
    private const int WM_KEYDOWN = 0x0100;
    private const int WM_KEYUP = 0x0101;
    private const int WM_SYSKEYDOWN = 0x0104;
    private const int WM_SYSKEYUP = 0x0105;
    private const int LLKHF_INJECTED = 0x10;
    private const uint VK_LWIN = 0x5B;
    private const uint VK_RWIN = 0x5C;
    // Stamped on the Win press this hook replays, so it is recognised and left alone.
    private const long ReplayMark = 0x4E53;

    private delegate IntPtr HookProc(int code, IntPtr wParam, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)]
    private struct KBDLLHOOKSTRUCT
    {
        public uint vkCode;
        public uint scanCode;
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
    [DllImport("user32.dll")] private static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
    [DllImport("kernel32.dll")] private static extern IntPtr GetModuleHandle(string name);
    [DllImport("user32.dll")] private static extern bool PeekMessage(out MSG msg, IntPtr hWnd, uint min, uint max, uint remove);
    [DllImport("user32.dll")] private static extern bool TranslateMessage(ref MSG msg);
    [DllImport("user32.dll")] private static extern IntPtr DispatchMessage(ref MSG msg);

    private static HookProc proc; // held so the delegate is not collected while the hook lives
    private static IntPtr hook = IntPtr.Zero;
    private static Thread thread;
    private static volatile bool running;
    private static volatile bool installed;
    private static bool winDown;
    private static bool combo;
    private static uint winVk;

    public static void Start()
    {
        if (installed) return;
        installed = true;
        running = true;
        thread = new Thread(Loop);
        thread.IsBackground = true;
        thread.Start();
    }

    public static void Stop()
    {
        running = false;
        installed = false;
    }

    private static void Loop()
    {
        proc = Callback;
        hook = SetWindowsHookEx(WH_KEYBOARD_LL, proc, GetModuleHandle(null), 0);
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
            if (PeekMessage(out msg, IntPtr.Zero, 0, 0, 1))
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

    private static IntPtr Callback(int code, IntPtr wParam, IntPtr lParam)
    {
        if (code < 0) return CallNextHookEx(hook, code, wParam, lParam);

        KBDLLHOOKSTRUCT data = (KBDLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(KBDLLHOOKSTRUCT));
        // Our own replay must never be mistaken for a real key press. Injected input from anywhere
        // else is treated as real, which also makes the hook testable.
        if ((data.flags & LLKHF_INJECTED) != 0 && data.extraInfo.ToInt64() == ReplayMark)
            return CallNextHookEx(hook, code, wParam, lParam);

        int message = wParam.ToInt32();
        bool down = message == WM_KEYDOWN || message == WM_SYSKEYDOWN;
        bool up = message == WM_KEYUP || message == WM_SYSKEYUP;
        bool isWin = data.vkCode == VK_LWIN || data.vkCode == VK_RWIN;

        if (down && isWin)
        {
            winDown = true;
            combo = false;
            winVk = data.vkCode;
            return (IntPtr)1; // the bare Windows key never reaches Windows
        }

        if (down && winDown && !combo)
        {
            // Windows went down, then another key: hand Windows the press back so Win+<key> works.
            combo = true;
            keybd_event((byte)winVk, 0, 0, new UIntPtr((ulong)ReplayMark));
            return CallNextHookEx(hook, code, wParam, lParam);
        }

        if (up && isWin && data.vkCode == winVk)
        {
            bool tap = winDown && !combo;
            winDown = false;
            if (tap)
            {
                Console.Out.WriteLine("win");
                Console.Out.Flush();
                return (IntPtr)1;
            }
            return CallNextHookEx(hook, code, wParam, lParam);
        }

        return CallNextHookEx(hook, code, wParam, lParam);
    }
}
'@

[NsWinKey]::Start()

$stdin = [Console]::In
while ($true) {
    $line = $stdin.ReadLine()
    if ($null -eq $line) { break }
    if ($line.Trim() -eq 'quit') { break }
}

[NsWinKey]::Stop()
Start-Sleep -Milliseconds 80
