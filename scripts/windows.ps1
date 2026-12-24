# NetStar Shell window helper.
# Long-lived process: reads one command per line on stdin, writes one JSON line to stdout.
#   poll    -> { "type": "windows", "items": [...], "focused": <pid> }
#   focus:H -> { "type": "ack", "ok": true|false }   (brings window H forward, un-minimising it)
#   quit    -> exits

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'SilentlyContinue'

# Window icons are handed over as PNGs; System.Drawing does the conversion.
Add-Type -AssemblyName System.Drawing

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public class NsWindows {
    private delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumProc callback, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll", EntryPoint = "GetWindowTextW", CharSet = CharSet.Unicode)]
    private static extern int GetWindowTextW(IntPtr hWnd, StringBuilder text, int maxCount);

    [DllImport("user32.dll", EntryPoint = "GetWindowTextLengthW", CharSet = CharSet.Unicode)]
    private static extern int GetWindowTextLengthW(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);

    [DllImport("user32.dll", EntryPoint = "GetClassNameW", CharSet = CharSet.Unicode)]
    private static extern int GetClassNameW(IntPtr hWnd, StringBuilder name, int maxCount);

    [DllImport("user32.dll", EntryPoint = "GetWindowLongW")]
    private static extern int GetWindowLongW(IntPtr hWnd, int index);

    [DllImport("user32.dll")]
    private static extern IntPtr GetWindow(IntPtr hWnd, uint command);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern IntPtr GetShellWindow();

    [DllImport("shell32.dll")]
    private static extern int SHGetPropertyStoreForWindow(IntPtr hwnd, ref Guid iid, out IPropertyStore store);

    [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IPropertyStore
    {
        int GetCount(out uint count);
        int GetAt(uint index, out PROPERTYKEY key);
        int GetValue(ref PROPERTYKEY key, out PROPVARIANT value);
        int SetValue(ref PROPERTYKEY key, ref PROPVARIANT value);
        int Commit();
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct PROPERTYKEY { public Guid fmtid; public uint pid; }

    [StructLayout(LayoutKind.Sequential)]
    private struct PROPVARIANT
    {
        public ushort vt; public ushort reserved1; public ushort reserved2; public ushort reserved3;
        public IntPtr pointer; public IntPtr pointer2;
    }

    private static readonly Guid IID_IPropertyStore = new Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99");
    private static readonly Guid GUID_AppUserModel = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3");

    public static List<string[]> List() {
        List<string[]> found = new List<string[]>();
        EnumWindows(delegate(IntPtr hWnd, IntPtr lParam) {
            if (!IsWindowVisible(hWnd)) return true;

            int length = GetWindowTextLengthW(hWnd);
            if (length <= 0) return true;

            StringBuilder sb = new StringBuilder(length + 2);
            GetWindowTextW(hWnd, sb, sb.Capacity);
            string title = sb.ToString().Trim();
            if (title.Length == 0) return true;

            int exStyle = GetWindowLongW(hWnd, -20);
            if ((exStyle & 0x00000080) != 0) return true; // WS_EX_TOOLWINDOW

            uint pid;
            GetWindowThreadProcessId(hWnd, out pid);
            if (pid == 0) return true;

            RECT bounds;
            if (!GetWindowRect(hWnd, out bounds)) return true;
            found.Add(new string[] {
                hWnd.ToInt64().ToString(), pid.ToString(), title, AppUserModelId(hWnd),
                (bounds.right - bounds.left).ToString(), (bounds.bottom - bounds.top).ToString()
            });
            return true;
        }, IntPtr.Zero);
        return found;
    }

    // Chromium gives an installed web app's window an AppUserModelID of
    // "<browser>.<app id>", while a plain browser window carries just "<browser>".
    public static string AppUserModelId(IntPtr hwnd)
    {
        try
        {
            Guid iid = IID_IPropertyStore;
            IPropertyStore store;
            if (SHGetPropertyStoreForWindow(hwnd, ref iid, out store) != 0 || store == null) return "";
            PROPERTYKEY key = new PROPERTYKEY();
            key.fmtid = GUID_AppUserModel;
            key.pid = 5; // PKEY_AppUserModel_ID
            PROPVARIANT value;
            if (store.GetValue(ref key, out value) != 0) return "";
            if (value.vt != 31 || value.pointer == IntPtr.Zero) return ""; // VT_LPWSTR
            return Marshal.PtrToStringUni(value.pointer) ?? "";
        }
        catch
        {
            return "";
        }
    }

    public static uint ForegroundPid() {
        IntPtr handle = GetForegroundWindow();
        if (handle == IntPtr.Zero) return 0;
        uint pid;
        GetWindowThreadProcessId(handle, out pid);
        return pid;
    }

    public static long ForegroundHandle() {
        return GetForegroundWindow().ToInt64();
    }

    // No shell window means nothing else owns the shell, so NetStar Shell is the shell.
    public static bool NoShellRunning() {
        return GetShellWindow() == IntPtr.Zero;
    }


    [DllImport("user32.dll")]
    private static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool IsZoomed(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr hWnd, int command);

    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern void keybd_event(byte virtualKey, byte scanCode, uint flags, UIntPtr extraInfo);

    [DllImport("user32.dll")]
    private static extern uint MapVirtualKeyW(uint code, uint mapType);

    [DllImport("user32.dll")]
    private static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool attach);

    [DllImport("user32.dll")]
    private static extern bool BringWindowToTop(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern void SwitchToThisWindow(IntPtr hWnd, bool altTab);

    [DllImport("kernel32.dll")]
    private static extern uint GetCurrentThreadId();

    [DllImport("user32.dll")]
    private static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int left; public int top; public int right; public int bottom; }

    [DllImport("user32.dll")]
    private static extern bool PostMessageW(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr SendMessageW(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll", EntryPoint = "GetClassLongPtrW")]
    private static extern IntPtr GetClassLongPtrW(IntPtr hWnd, int index);

    // The icon a window shows is often better than the one on its .exe: Electron apps in particular
    // carry their logo on the window while the executable has none. The window's own icon is asked
    // for first, then the one its window class was registered with.
    public static IntPtr WindowIcon(long handle)
    {
        IntPtr hWnd = new IntPtr(handle);
        if (hWnd == IntPtr.Zero) return IntPtr.Zero;
        const uint WM_GETICON = 0x007F;
        IntPtr icon = SendMessageW(hWnd, WM_GETICON, new IntPtr(1), IntPtr.Zero); // ICON_BIG
        if (icon != IntPtr.Zero) return icon;
        icon = SendMessageW(hWnd, WM_GETICON, new IntPtr(2), IntPtr.Zero); // ICON_SMALL2
        if (icon != IntPtr.Zero) return icon;
        icon = GetClassLongPtrW(hWnd, -14); // GCLP_HICON
        if (icon != IntPtr.Zero) return icon;
        return GetClassLongPtrW(hWnd, -34); // GCLP_HICONSM
    }

    // A site that is already open is focused, not resized: its own size and state stay.
    // Windows only lets a foreground process take the foreground away; a synthetic Alt tap gives
    // this helper the recent input Windows wants before it asks.
    public static bool Focus(long handle) {
        IntPtr hWnd = new IntPtr(handle);
        if (hWnd == IntPtr.Zero) return false;
        if (IsIconic(hWnd)) ShowWindow(hWnd, 9); // SW_RESTORE
        IntPtr front = GetForegroundWindow();
        // Being the foreground window is not the same as being on top: the bar and the launcher sit
        // above it, and an app that was maximised behind one is still where the user cannot see it.
        if (front == hWnd)
        {
            BringWindowToTop(hWnd);
            return true;
        }

        // A background helper cannot normally take the foreground from a Chromium window. A
        // synthetic Alt tap gives this thread the recent input Windows wants, without clicking
        // or otherwise disturbing the foreground app.
        keybd_event(0x12, 0, 0, UIntPtr.Zero); // VK_MENU
        keybd_event(0x12, 0, 2, UIntPtr.Zero); // KEYEVENTF_KEYUP

        // The foreground window's thread owns the input state Windows checks before it hands the
        // foreground over. Sharing it for the length of the call is what makes the click work when
        // NetStar Shell's own bar is the foreground window — the case a bare SetForegroundWindow loses.
        uint frontPid = 0;
        uint frontThread = GetWindowThreadProcessId(front, out frontPid);
        uint selfThread = GetCurrentThreadId();
        bool attached = frontThread != 0 && frontThread != selfThread &&
            AttachThreadInput(selfThread, frontThread, true);
        try {
            BringWindowToTop(hWnd);
            SetForegroundWindow(hWnd);
        }
        finally {
            if (attached) AttachThreadInput(selfThread, frontThread, false);
        }

        // Activation is posted, not immediate. Report what the user will actually see, so the
        // bar does not hide the launcher on a no-op.
        for (int attempt = 0; attempt < 30; attempt++) {
            if (GetForegroundWindow() == hWnd) return true;
            Thread.Sleep(10);
        }

        // Last resort: the switch Alt+Tab itself uses, for a window Windows still will not hand
        // over — a click that does nothing leaves the user alt-tabbing to get the window back.
        SwitchToThisWindow(hWnd, true);
        for (int attempt = 0; attempt < 30; attempt++) {
            if (GetForegroundWindow() == hWnd) return true;
            Thread.Sleep(10);
        }
        return false;
    }

    // A click on NetStar Shell's bar: bring the window up maximised, or put it away when it already has
    // the foreground.
    public static bool Maximize(long handle)
    {
        IntPtr hWnd = new IntPtr(handle);
        if (hWnd == IntPtr.Zero) return false;
        if (IsIconic(hWnd)) ShowWindow(hWnd, 9); // SW_RESTORE comes before maximising
        ShowWindow(hWnd, 3); // SW_MAXIMIZE
        // Maximising a window that is already maximised changes nothing, so it stays behind the
        // window in front of it; the raise is what the click is for.
        BringWindowToTop(hWnd);
        return Focus(handle);
    }

    public static bool Minimize(long handle)
    {
        IntPtr hWnd = new IntPtr(handle);
        if (hWnd == IntPtr.Zero) return false;
        return ShowWindow(hWnd, 6); // SW_MINIMIZE
    }

    public static bool Minimized(long handle)
    {
        IntPtr hWnd = new IntPtr(handle);
        return hWnd != IntPtr.Zero && IsIconic(hWnd);
    }

    public static bool Maximized(long handle)
    {
        IntPtr hWnd = new IntPtr(handle);
        return hWnd != IntPtr.Zero && IsZoomed(hWnd);
    }

    // A dialog belongs to the window that opened it. That window is part of its app, not an app on
    // the screen of its own, so it is not something the shell puts full screen.
    public static bool Owned(long handle)
    {
        IntPtr hWnd = new IntPtr(handle);
        return hWnd != IntPtr.Zero && GetWindow(hWnd, 4) != IntPtr.Zero; // GW_OWNER
    }

    // Back and Forward, sent to one named window: the arrows in NetStar Shell's bar act on the window
    // the user was working in, not on whatever holds the keyboard when the click lands. Windows
    // delivers keystrokes to the foreground window's queue and nowhere else, so the window is
    // brought forward first — a window that will not come forward is reported instead of
    // half-sent, because a keystroke sent into the background silently never arrives.
    public static bool Navigate(long handle, bool forward)
    {
        IntPtr hWnd = new IntPtr(handle);
        if (hWnd == IntPtr.Zero) return false;
        if (GetForegroundWindow() != hWnd && !Focus(handle)) return false;
        if (GetForegroundWindow() != hWnd) return false;

        const byte VK_MENU = 0x12;
        byte key = forward ? (byte)0x27 : (byte)0x25; // VK_RIGHT / VK_LEFT
        // Alt down first, on its own: a browser reads Alt+Left as Back only once Alt is already
        // down, and the arrow has to carry the extended flag a real keyboard gives it.
        keybd_event(VK_MENU, 0, 0, UIntPtr.Zero);
        Thread.Sleep(12);
        keybd_event(key, 0, 1, UIntPtr.Zero); // KEYEVENTF_EXTENDEDKEY
        Thread.Sleep(12);
        keybd_event(key, 0, 3, UIntPtr.Zero); // KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP
        Thread.Sleep(12);
        keybd_event(VK_MENU, 0, 2, UIntPtr.Zero); // KEYEVENTF_KEYUP
        return true;
    }

    // One plain function key (F2, F4) to whatever is in front: the panel's state rows, which hide
    // themselves first so that window is the game. The scan code matters: SDL reads the key by its
    // scan code, and a key sent with none is a key it never sees.
    public static bool PressKey(byte key)
    {
        byte scan = (byte)MapVirtualKeyW(key, 0);
        keybd_event(key, scan, 0, UIntPtr.Zero);
        Thread.Sleep(14);
        keybd_event(key, scan, 2, UIntPtr.Zero); // KEYEVENTF_KEYUP
        return true;
    }

    // A media or volume key, sent the way the keyboard's own buttons send it: whatever is playing
    // answers, so NetStar Shell never has to know who that is.
    public static bool MediaKey(byte key)
    {
        keybd_event(key, 0, 1, UIntPtr.Zero); // KEYEVENTF_EXTENDEDKEY
        Thread.Sleep(12);
        keybd_event(key, 0, 3, UIntPtr.Zero); // KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP
        return true;
    }

    // Alt+F4 exactly as a keyboard sends it, and only to a window that is in front: Windows delivers
    // keys to the foreground window's queue and nowhere else, so a window that already lost focus is
    // reported instead of half-closed. Games that ignore WM_CLOSE in exclusive fullscreen still quit
    // on this, because it is the combination they already answer.
    public static bool AltF4(long handle)
    {
        IntPtr hWnd = new IntPtr(handle);
        if (hWnd == IntPtr.Zero || GetForegroundWindow() != hWnd) return false;

        const byte VK_MENU = 0x12;
        const byte VK_F4 = 0x73;
        keybd_event(VK_MENU, 0, 0, UIntPtr.Zero);
        Thread.Sleep(12);
        keybd_event(VK_F4, 0, 0, UIntPtr.Zero);
        Thread.Sleep(12);
        keybd_event(VK_F4, 0, 2, UIntPtr.Zero); // KEYEVENTF_KEYUP
        Thread.Sleep(12);
        keybd_event(VK_MENU, 0, 2, UIntPtr.Zero); // KEYEVENTF_KEYUP
        return true;
    }

    // Closing is asked for, not forced: the window gets WM_CLOSE and can still prompt to save.
    public static bool Close(long handle)
    {
        IntPtr hWnd = new IntPtr(handle);
        if (hWnd == IntPtr.Zero) return false;
        return PostMessageW(hWnd, 0x0010, IntPtr.Zero, IntPtr.Zero); // WM_CLOSE
    }

    [DllImport("user32.dll", EntryPoint = "LoadCursorFromFileW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr LoadCursorFromFileW(string path);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool SetSystemCursor(IntPtr cursor, uint id);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool SystemParametersInfoW(uint action, uint param, IntPtr value, uint winIni);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr LoadCursorW(IntPtr instance, IntPtr name);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr CopyImage(IntPtr image, uint type, int cx, int cy, uint flags);

    private const uint IMAGE_CURSOR = 2;
    // The three pointers NetStar Shell draws: the arrow, the text I-beam and the link hand (OCR_NORMAL,
    // OCR_IBEAM, OCR_HAND). Replacing these changes the pointer every window draws.
    private static readonly uint[] PointerIds = new uint[] { 32512, 32513, 32649 };
    // What each of them looked like before the first replacement, kept as our own copy. Reloading the
    // cursor scheme does not reliably undo a replaced pointer; handing the exact one back does.
    private static IntPtr[] savedPointers = new IntPtr[3];

    public static bool RememberPointers()
    {
        for (int i = 0; i < PointerIds.Length; i++)
        {
            IntPtr current = LoadCursorW(IntPtr.Zero, new IntPtr((int)PointerIds[i]));
            if (current != IntPtr.Zero) savedPointers[i] = CopyImage(current, IMAGE_CURSOR, 0, 0, 0);
        }
        return true;
    }

    public static bool SetPointerAt(int index, string path)
    {
        if (index < 0 || index >= PointerIds.Length) return false;
        IntPtr cursor = LoadCursorFromFileW(path);
        if (cursor == IntPtr.Zero) return false;
        // SetSystemCursor takes the handle over, so it must not be freed here.
        return SetSystemCursor(cursor, PointerIds[index]);
    }

    public static bool RestorePointerAt(int index)
    {
        if (index < 0 || index >= PointerIds.Length) return false;
        IntPtr saved = savedPointers[index];
        // Nothing remembered (a helper that has just started): the user's own scheme is reloaded.
        if (saved == IntPtr.Zero) return SystemParametersInfoW(0x0057, 0, IntPtr.Zero, 0);
        IntPtr copy = CopyImage(saved, IMAGE_CURSOR, 0, 0, 0);
        if (copy == IntPtr.Zero) return SystemParametersInfoW(0x0057, 0, IntPtr.Zero, 0);
        return SetSystemCursor(copy, PointerIds[index]);
    }

    public static bool RestorePointers()
    {
        bool ok = true;
        for (int i = 0; i < PointerIds.Length; i++)
        {
            if (!RestorePointerAt(i)) ok = false;
        }
        return ok;
    }


}
'@

$stdin = [Console]::In
$stdout = [Console]::Out
# Whether the pointer is currently NetStar Shell's dot, so it is put back however this process ends.
$pointerSet = $false

# The app that owns this helper. NetStar Shell's own stdin can stay open after NetStar Shell is gone (other
# processes of its hold the pipe), so input ending is not a reliable sign that the app has exited.
# The read below is timed, and this pid is checked whenever nothing arrives, so the pointer cannot
# outlive the app whether it quit or was killed.
$parentPid = 0
if ($args.Length -gt 0) { [void][int]::TryParse([string]$args[0], [ref]$parentPid) }

# A closed input pipe is a terminating error rather than an empty line, so it is caught here: the
# pointer goes back before this process leaves, whatever made it leave.
trap { if ($pointerSet) { [void][NsWindows]::RestorePointers() }; exit 0 }

# Input is read in pieces with a timeout rather than one blocking line at a time: a blocked read
# would never notice the app disappearing.
$pending = ''
$buffer = New-Object byte[] 8192
$inStream = [Console]::OpenStandardInput()
$reading = $null

while ($true) {
    # Everything already buffered is answered before more input is waited for. A burst of requests —
    # the bar's poll, the window watch and a click arriving together — is one read, and answering
    # only the first line of it left the rest sitting until the next command arrived, which put
    # seconds between a click on the bar and the window it raised.
    $breakAt = $pending.IndexOf("`n")
    if ($breakAt -lt 0) {
        if ($null -eq $reading) { $reading = $inStream.ReadAsync($buffer, 0, $buffer.Length) }
        if (-not $reading.Wait(500)) {
            if ($parentPid -gt 0 -and -not (Get-Process -Id $parentPid -ErrorAction SilentlyContinue)) { break }
            continue
        }
        $count = $reading.Result
        $reading = $null
        if ($count -le 0) { break }
        $pending += [System.Text.Encoding]::UTF8.GetString($buffer, 0, $count)
        continue
    }
    $line = $pending.Substring(0, $breakAt).Trim()
    $pending = $pending.Substring($breakAt + 1)
    if ($line -eq '') { continue }

    if ($line -eq 'quit') {
        if ($pointerSet) { [void][NsWindows]::RestorePointers() }
        break
    }

    # "<command> <requestId>" - the id is echoed back so late replies are ignored by the client.
    $parts = $line -split '\s+', 2
    $command = $parts[0]
    $requestId = if ($parts.Length -gt 1) { $parts[1].Trim() } else { '' }

    if ($command -eq 'poll') {
        $items = @()
        foreach ($w in [NsWindows]::List()) {
            $processId = [int]$w[1]
            $proc = Get-Process -Id $processId
            if ($null -eq $proc) { continue }
            $items += [pscustomobject]@{
                hwnd    = [int64]$w[0]
                pid     = $processId
                title   = $w[2]
                aumid   = $w[3]
                width   = [int]$w[4]
                height  = [int]$w[5]
                process = $proc.ProcessName
                exe     = $proc.Path
                owned   = [bool][NsWindows]::Owned([int64]$w[0])
                minimized = [bool][NsWindows]::Minimized([int64]$w[0])
                maximized = [bool][NsWindows]::Maximized([int64]$w[0])
            }
        }
        $payload = @{
            type    = 'windows'
            id      = $requestId
            items   = @($items)
            focused = [int][NsWindows]::ForegroundPid()
            focusedWindow = [int64][NsWindows]::ForegroundHandle()
            shell   = [bool][NsWindows]::NoShellRunning()
        }
        $stdout.WriteLine(($payload | ConvertTo-Json -Compress -Depth 4))
    }
    elseif ($command -like 'media:*') {
        # The keyboard's own keys, so the panel's Play/Pause, Next, Previous and volume rows act on
        # whatever is playing rather than on a media player NetStar Shell would have to know about.
        $keys = @{
            playpause = 0xB3
            next      = 0xB0
            prev      = 0xB1
            mute      = 0xAD
            volup     = 0xAF
            voldown   = 0xAE
        }
        $name = $command.Substring(6)
        $ok = $false
        if ($keys.ContainsKey($name)) {
            $ok = [NsWindows]::MediaKey([byte]$keys[$name])
        }
        $stdout.WriteLine((@{ type = 'ack'; id = $requestId; ok = $ok } | ConvertTo-Json -Compress))
    }
    elseif ($command -like 'exit:*') {
        # Select+Start's way out of a game: Alt+F4 to the window in front, which is the request every
        # emulator and game already answers. A window that is no longer in front is asked politely
        # instead, since a keystroke aimed at the wrong window would close that one.
        $handle = [int64]0
        [void][int64]::TryParse($command.Substring(5), [ref]$handle)
        $sent = $false
        if ($handle -ne 0) {
            # Hiding the panel hands the focus back to the game on most systems, but not always, and a
            # keystroke only reaches the window that is in front: that window is put back in front
            # first, and asked to close only once it is there.
            if ([NsWindows]::ForegroundHandle() -ne $handle) {
                [void][NsWindows]::Focus($handle)
                Start-Sleep -Milliseconds 180
            }
            if ([NsWindows]::ForegroundHandle() -eq $handle) {
                $sent = [NsWindows]::AltF4($handle)
            }
            else {
                $sent = [NsWindows]::Close($handle)
            }
        }
        $stdout.WriteLine((@{ type = 'ack'; id = $requestId; ok = $sent } | ConvertTo-Json -Compress))
    }
    elseif ($command -like 'key:*') {
        # "key:<vk>:<handle>" - a function key for the game the panel was over, and only while that
        # window is in front: a keystroke aimed at the wrong window would type into it instead.
        $pieces = $command.Substring(4) -split ':'
        $vk = 0
        $handle = [int64]0
        [void][int]::TryParse($pieces[0], [ref]$vk)
        if ($pieces.Length -gt 1) { [void][int64]::TryParse($pieces[1], [ref]$handle) }
        $ok = $false
        if ($vk -gt 0 -and $handle -ne 0) {
            # Same as the close request: the game is put back in front first, because a key only lands
            # on the window that has the focus, and the panel has just given it up. A bare Alt tap
            # before the handoff is what lets a background process ask for the focus at all.
            if ([NsWindows]::ForegroundHandle() -ne $handle) {
                [void][NsWindows]::PressKey(0x12)
                [void][NsWindows]::Focus($handle)
                Start-Sleep -Milliseconds 180
            }
            if ([NsWindows]::ForegroundHandle() -eq $handle) {
                $ok = [NsWindows]::PressKey([byte]$vk)
            }
        }
        $stdout.WriteLine((@{ type = 'ack'; id = $requestId; ok = $ok } | ConvertTo-Json -Compress))
    }
    elseif ($command -like 'end:*') {
        # The last resort when a game answers Alt+F4 with a dialog of its own and will not go: the
        # process behind that window is ended. This helper's own pid, the launcher's, and any other
        # electron process are refused, so a wrong number cannot take NetStar Shell down with it.
        $target = 0
        [void][int]::TryParse($command.Substring(4), [ref]$target)
        $ok = $false
        if ($target -gt 0 -and $target -ne $PID -and $target -ne $parentPid) {
            $proc = Get-Process -Id $target -ErrorAction SilentlyContinue
            if ($null -ne $proc -and $proc.ProcessName -ne 'electron') {
                try {
                    Stop-Process -Id $target -Force -ErrorAction Stop
                    $ok = $true
                }
                catch {
                    $ok = $false
                }
            }
        }
        $stdout.WriteLine((@{ type = 'ack'; id = $requestId; ok = $ok } | ConvertTo-Json -Compress))
    }
    elseif ($command -like 'focus:*') {
        $handle = [int64]0
        [void][int64]::TryParse($command.Substring(6), [ref]$handle)
        $ok = $false
        if ($handle -ne 0) {
            $ok = [NsWindows]::Focus($handle)
        }
        $stdout.WriteLine((@{ type = 'ack'; id = $requestId; ok = $ok } | ConvertTo-Json -Compress))
    }
    elseif ($command -like 'maximize:*') {
        $handle = [int64]0
        [void][int64]::TryParse($command.Substring(9), [ref]$handle)
        $ok = $false
        if ($handle -ne 0) {
            $ok = [NsWindows]::Maximize($handle)
        }
        $stdout.WriteLine((@{ type = 'ack'; id = $requestId; ok = $ok } | ConvertTo-Json -Compress))
    }
    elseif ($command -like 'minimize:*') {
        $handle = [int64]0
        [void][int64]::TryParse($command.Substring(9), [ref]$handle)
        $ok = $false
        if ($handle -ne 0) {
            $ok = [NsWindows]::Minimize($handle)
        }
        $stdout.WriteLine((@{ type = 'ack'; id = $requestId; ok = $ok } | ConvertTo-Json -Compress))
    }
    elseif ($command -like 'icon:*') {
        $handle = [int64]0
        [void][int64]::TryParse($command.Substring(5), [ref]$handle)
        $reply = @{ type = 'ack'; id = $requestId; ok = $false; png = '' }
        if ($handle -ne 0) {
            try {
                $hIcon = [NsWindows]::WindowIcon($handle)
                if ($hIcon -ne [IntPtr]::Zero) {
                    $icon = [System.Drawing.Icon]::FromHandle($hIcon)
                    $bitmap = $icon.ToBitmap()
                    $stream = New-Object System.IO.MemoryStream
                    $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
                    $reply = @{
                        type = 'ack'; id = $requestId; ok = $true
                        png = [Convert]::ToBase64String($stream.ToArray())
                        width = $bitmap.Width; height = $bitmap.Height
                    }
                    $stream.Dispose()
                    $bitmap.Dispose()
                }
            } catch {
                # a window with no icon to give stays without one
            }
        }
        $stdout.WriteLine(($reply | ConvertTo-Json -Compress))
    }
    elseif ($command -like 'state:*') {
        $handle = [int64]0
        [void][int64]::TryParse($command.Substring(6), [ref]$handle)
        $reply = @{ type = 'ack'; id = $requestId; ok = $false; minimized = $false; maximized = $false }
        if ($handle -ne 0) {
            $reply = @{
                type = 'ack'; id = $requestId; ok = $true
                minimized = [bool][NsWindows]::Minimized($handle)
                maximized = [bool][NsWindows]::Maximized($handle)
            }
        }
        $stdout.WriteLine(($reply | ConvertTo-Json -Compress))
    }
    elseif ($command -like 'nav:*') {
        # "nav:<handle>:<back|forward>"
        $split = $command.Substring(4) -split ':', 2
        $handle = [int64]0
        if ($split.Length -gt 0) { [void][int64]::TryParse($split[0], [ref]$handle) }
        $ok = $false
        if ($handle -ne 0 -and $split.Length -gt 1) {
            $ok = [NsWindows]::Navigate($handle, ($split[1] -eq 'forward'))
        }
        $stdout.WriteLine((@{ type = 'ack'; id = $requestId; ok = $ok } | ConvertTo-Json -Compress))
    }
    elseif ($command -like 'close:*') {
        $handle = [int64]0
        [void][int64]::TryParse($command.Substring(6), [ref]$handle)
        $ok = $false
        if ($handle -ne 0) {
            $ok = [NsWindows]::Close($handle)
        }
        $stdout.WriteLine((@{ type = 'ack'; id = $requestId; ok = $ok } | ConvertTo-Json -Compress))
    }
    elseif ($command -like 'cursor:*') {
        # "cursor:<arrow>|<text>|<hand>" - the paths are quoted because they may contain spaces, and an
        # empty one puts that pointer back. All three empty puts the whole scheme back.
        $paths = @($command.Substring(7).Trim().Trim('"') -split '\|')
        $ok = $true
        $set = $false
        if (-not $pointerSet -and ($paths | Where-Object { $_ -ne '' })) { [void][NsWindows]::RememberPointers() }
        for ($i = 0; $i -lt 3; $i++) {
            $file = if ($i -lt $paths.Length) { $paths[$i].Trim() } else { '' }
            if ($file -eq '') {
                if (-not [NsWindows]::RestorePointerAt($i)) { $ok = $false }
            }
            elseif ([NsWindows]::SetPointerAt($i, $file)) { $set = $true }
            else { $ok = $false }
        }
        $pointerSet = $set
        $stdout.WriteLine((@{ type = 'ack'; id = $requestId; ok = $ok } | ConvertTo-Json -Compress))
    }
    else {
        $stdout.WriteLine((@{ type = 'error'; id = $requestId; message = 'unknown command' } | ConvertTo-Json -Compress))
    }

    $stdout.Flush()
}

# The helper was asked to leave (or its input closed): the desktop gets its own pointer back, so a
# NetStar Shell that dies cannot leave the dot behind until the next sign-in.
if ($pointerSet) { [void][NsWindows]::RestorePointers() }
