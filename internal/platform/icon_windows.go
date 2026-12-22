//go:build windows

package platform

import (
	"bytes"
	"errors"
	"image"
	"image/png"
	"runtime"
	"syscall"
	"unsafe"
)

// FileIcon reads the large icon Windows shows for a program file, shortcut
// or document and returns it as PNG bytes. It ports Electron's
// app.getFileIcon(path, {size: 'large'}) without a runtime dependency: the
// shell API gives the HICON, and GDI hands over its pixels.
var (
	ole32                   = syscall.NewLazyDLL("ole32.dll")
	gdi32                   = syscall.NewLazyDLL("gdi32.dll")
	user32                  = syscall.NewLazyDLL("user32.dll")
	coInitializeEx          = ole32.NewProc("CoInitializeEx")
	coUninitialize          = ole32.NewProc("CoUninitialize")
	getIconInfo             = user32.NewProc("GetIconInfo")
	destroyIcon             = user32.NewProc("DestroyIcon")
	getDC                   = user32.NewProc("GetDC")
	releaseDC               = user32.NewProc("ReleaseDC")
	deleteObject            = gdi32.NewProc("DeleteObject")
	createCompatibleDC      = gdi32.NewProc("CreateCompatibleDC")
	deleteDC                = gdi32.NewProc("DeleteDC")
	getDIBits               = gdi32.NewProc("GetDIBits")
	getObjectW              = gdi32.NewProc("GetObjectW")
	shellGetFileInfoW       = shell32.NewProc("SHGetFileInfoW")
	shGetFileInfoIcon       = 0x0100 // SHGFI_ICON
	shGetFileInfoLargeIcon  = 0x0000 // SHGFI_LARGEICON
	coInitApartmentThreaded = 0x0002
)

type shFileInfoW struct {
	hIcon        syscall.Handle
	iIcon        int32
	dwAttributes uint32
	szDisplay    [260]uint16
	szType       [80]uint16
}

type iconInfoW struct {
	fIcon    int32
	xHotspot uint32
	yHotspot uint32
	hbmMask  syscall.Handle
	hbmColor syscall.Handle
}

type bitmapW struct {
	bmType       int32
	bmWidth      int32
	bmHeight     int32
	bmWidthBytes int32
	bmPlanes     uint16
	bmBitsPixel  uint16
	bmBits       uintptr
}

type bitmapInfoHeaderW struct {
	biSize          uint32
	biWidth         int32
	biHeight        int32
	biPlanes        uint16
	biBitCount      uint16
	biCompression   uint32
	biSizeImage     uint32
	biXPelsPerMeter int32
	biYPelsPerMeter int32
	biClrUsed       uint32
	biClrImportant  uint32
}

type rgbQuad struct {
	blue, green, red, reserved byte
}

type bitmapInfoW struct {
	header bitmapInfoHeaderW
	colors [2]rgbQuad
}

// FileIcon returns a PNG copy of the file's large Windows icon.
func FileIcon(path string) ([]byte, error) {
	if path == "" {
		return nil, errors.New("no file to read an icon from")
	}
	// COM and the shell icon reader belong to one OS thread.
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	coInitializeEx.Call(0, uintptr(coInitApartmentThreaded))
	defer coUninitialize.Call()

	target, err := syscall.UTF16PtrFromString(path)
	if err != nil {
		return nil, err
	}
	var info shFileInfoW
	result, _, callErr := shellGetFileInfoW.Call(
		uintptr(unsafe.Pointer(target)),
		0,
		uintptr(unsafe.Pointer(&info)),
		unsafe.Sizeof(info),
		uintptr(shGetFileInfoIcon|shGetFileInfoLargeIcon),
	)
	if result == 0 || info.hIcon == 0 {
		if callErr != nil && callErr != syscall.Errno(0) {
			return nil, callErr
		}
		return nil, errors.New("Windows did not return an icon")
	}
	defer destroyIcon.Call(uintptr(info.hIcon))

	var details iconInfoW
	ok, _, _ := getIconInfo.Call(uintptr(info.hIcon), uintptr(unsafe.Pointer(&details)))
	if ok == 0 {
		return nil, errors.New("Windows did not describe the icon")
	}
	if details.hbmMask != 0 {
		defer deleteObject.Call(uintptr(details.hbmMask))
	}
	if details.hbmColor == 0 {
		return nil, errors.New("the icon has no colour bitmap")
	}
	defer deleteObject.Call(uintptr(details.hbmColor))

	var bmp bitmapW
	got, _, _ := getObjectW.Call(uintptr(details.hbmColor), unsafe.Sizeof(bmp), uintptr(unsafe.Pointer(&bmp)))
	if got == 0 || bmp.bmWidth <= 0 || bmp.bmHeight <= 0 {
		return nil, errors.New("the icon bitmap could not be read")
	}
	width, height := int(bmp.bmWidth), int(bmp.bmHeight)

	dc, _, _ := createCompatibleDC.Call(0)
	if dc == 0 {
		return nil, errors.New("a drawing surface could not be made")
	}
	defer deleteDC.Call(dc)

	header := bitmapInfoHeaderW{
		biSize:        uint32(unsafe.Sizeof(bitmapInfoHeaderW{})),
		biWidth:       int32(width),
		biHeight:      int32(-height), // top down, so row 0 is the top of the icon
		biPlanes:      1,
		biBitCount:    32,
		biCompression: 0, // BI_RGB
	}
	pixels := make([]byte, width*height*4)
	lines, _, _ := getDIBits.Call(
		dc,
		uintptr(details.hbmColor),
		0,
		uintptr(height),
		uintptr(unsafe.Pointer(&pixels[0])),
		uintptr(unsafe.Pointer(&header)),
		0, // DIB_RGB_COLORS
	)
	if lines == 0 {
		return nil, errors.New("the icon pixels could not be read")
	}

	// Pixel bytes arrive as blue, green, red, alpha. An icon drawn before
	// alpha channels has no alpha at all; its mask marks what is transparent.
	hasAlpha := false
	for i := 3; i < len(pixels); i += 4 {
		if pixels[i] != 0 {
			hasAlpha = true
			break
		}
	}
	img := image.NewNRGBA(image.Rect(0, 0, width, height))
	if !hasAlpha && details.hbmMask != 0 {
		mask := readMask(dc, details.hbmMask, width, height)
		for i := 0; i < width*height; i++ {
			r, g, b := pixels[i*4+2], pixels[i*4+1], pixels[i*4]
			alpha := uint8(255)
			if i < len(mask) && mask[i] {
				alpha = 0
			}
			img.Pix[i*4] = r
			img.Pix[i*4+1] = g
			img.Pix[i*4+2] = b
			img.Pix[i*4+3] = alpha
		}
	} else {
		for i := 0; i < width*height; i++ {
			img.Pix[i*4] = pixels[i*4+2]
			img.Pix[i*4+1] = pixels[i*4+1]
			img.Pix[i*4+2] = pixels[i*4]
			alpha := pixels[i*4+3]
			if !hasAlpha {
				alpha = 255
			}
			img.Pix[i*4+3] = alpha
		}
	}

	var out bytes.Buffer
	if err := png.Encode(&out, img); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

// readMask reads the one-bit transparency mask of an icon. A set bit means
// the pixel is transparent. It returns one bool per pixel in top-down order.
func readMask(dc uintptr, hbm syscall.Handle, width, height int) []bool {
	var bmp bitmapW
	got, _, _ := getObjectW.Call(uintptr(hbm), unsafe.Sizeof(bmp), uintptr(unsafe.Pointer(&bmp)))
	if got == 0 || bmp.bmWidth <= 0 || bmp.bmHeight <= 0 {
		return nil
	}
	// The mask bitmap may hold two stacked bitmaps; the AND mask is the first.
	stride := ((width + 31) / 32) * 4
	raw := make([]byte, stride*height)
	info := bitmapInfoW{}
	info.header = bitmapInfoHeaderW{
		biSize:        uint32(unsafe.Sizeof(bitmapInfoHeaderW{})),
		biWidth:       int32(width),
		biHeight:      int32(height), // bottom up
		biPlanes:      1,
		biBitCount:    1,
		biCompression: 0,
	}
	lines, _, _ := getDIBits.Call(
		dc,
		uintptr(hbm),
		0,
		uintptr(height),
		uintptr(unsafe.Pointer(&raw[0])),
		uintptr(unsafe.Pointer(&info)),
		0,
	)
	if lines == 0 {
		return nil
	}
	mask := make([]bool, width*height)
	for y := 0; y < height; y++ {
		row := height - 1 - y
		for x := 0; x < width; x++ {
			bits := raw[y*stride+x/8]
			if bits&(0x80>>uint(x%8)) != 0 {
				mask[row*width+x] = true
			}
		}
	}
	return mask
}
