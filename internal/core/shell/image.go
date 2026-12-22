package shell

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/color"
	"image/gif"
	"image/jpeg"
	"image/png"
	"math"
	"os"
	"path/filepath"
	"strings"
)

// pickImage reads a picture the user chose, shrinks it to fit maxSize and
// returns it as a data URL. Backdrops are stored as JPEG so a photograph fits
// in the store; icons stay PNG so their edges and transparency survive. It is
// the Go port of electron/main.js pickImage.
func (s *Shell) pickImage(title, button string, maxSize, jpegQuality, maxChars int) map[string]any {
	if s.d == nil || s.d.PickFile == nil {
		return map[string]any{"ok": false, "error": "The file picker is not available."}
	}
	file, ok := s.d.PickFile(title, button, "")
	if !ok || file == "" {
		return map[string]any{"ok": false, "cancelled": true}
	}
	data, err := os.ReadFile(file)
	if err != nil || len(data) == 0 {
		return map[string]any{"ok": false, "error": "That image could not be read."}
	}
	mime := imageMime(file)
	if mime == "" {
		return map[string]any{"ok": false, "error": "That image could not be read."}
	}

	img, _, decodeErr := image.Decode(bytes.NewReader(data))
	if decodeErr != nil {
		// A format Go cannot decode (webp, bmp, ico) is kept as it is for an
		// icon when it already fits. A backdrop must decode so it can be
		// resized and stored as JPEG.
		if jpegQuality > 0 {
			return map[string]any{"ok": false, "error": "That image could not be read."}
		}
		dataURL := "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(data)
		if len(dataURL) > maxChars {
			return map[string]any{"ok": false, "error": "That image is too large. Pick a smaller picture."}
		}
		return map[string]any{"ok": true, "dataUrl": dataURL, "name": filepath.Base(file)}
	}

	bounds := img.Bounds()
	width, height := bounds.Dx(), bounds.Dy()
	if width <= 0 || height <= 0 {
		return map[string]any{"ok": false, "error": "That image could not be read."}
	}
	if maxSize > 0 && (width > maxSize || height > maxSize) {
		scale := math.Min(1, float64(maxSize)/float64(max(width, height)))
		newWidth := int(math.Round(float64(width) * scale))
		newHeight := int(math.Round(float64(height) * scale))
		if newWidth < 1 {
			newWidth = 1
		}
		if newHeight < 1 {
			newHeight = 1
		}
		img = resizeBilinear(img, newWidth, newHeight)
	}

	var out bytes.Buffer
	dataMime := "image/png"
	if jpegQuality > 0 {
		dataMime = "image/jpeg"
		if err := jpeg.Encode(&out, img, &jpeg.Options{Quality: jpegQuality}); err != nil {
			return map[string]any{"ok": false, "error": "That image could not be read."}
		}
	} else {
		if err := png.Encode(&out, img); err != nil {
			return map[string]any{"ok": false, "error": "That image could not be read."}
		}
	}
	dataURL := "data:" + dataMime + ";base64," + base64.StdEncoding.EncodeToString(out.Bytes())
	if len(dataURL) > maxChars {
		return map[string]any{"ok": false, "error": "That image is too large. Pick a smaller picture."}
	}
	return map[string]any{"ok": true, "dataUrl": dataURL, "name": filepath.Base(file)}
}

func imageMime(file string) string {
	switch strings.ToLower(filepath.Ext(file)) {
	case ".png":
		return "image/png"
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".webp":
		return "image/webp"
	case ".gif":
		return "image/gif"
	case ".bmp":
		return "image/bmp"
	case ".ico":
		return "image/x-icon"
	}
	return ""
}

// resizeBilinear scales an image with bilinear sampling. It is enough for a
// Start button icon and a full-screen backdrop.
func resizeBilinear(src image.Image, width, height int) *image.NRGBA {
	bounds := src.Bounds()
	srcW, srcH := bounds.Dx(), bounds.Dy()
	dst := image.NewNRGBA(image.Rect(0, 0, width, height))
	if srcW == 0 || srcH == 0 {
		return dst
	}
	xRatio := float64(srcW) / float64(width)
	yRatio := float64(srcH) / float64(height)
	sample := func(x, y int) color.NRGBA {
		if x < 0 {
			x = 0
		}
		if y < 0 {
			y = 0
		}
		if x >= srcW {
			x = srcW - 1
		}
		if y >= srcH {
			y = srcH - 1
		}
		return color.NRGBAModel.Convert(src.At(bounds.Min.X+x, bounds.Min.Y+y)).(color.NRGBA)
	}
	for y := 0; y < height; y++ {
		sy := (float64(y)+0.5)*yRatio - 0.5
		y0 := int(math.Floor(sy))
		fy := sy - float64(y0)
		for x := 0; x < width; x++ {
			sx := (float64(x)+0.5)*xRatio - 0.5
			x0 := int(math.Floor(sx))
			fx := sx - float64(x0)
			c00 := sample(x0, y0)
			c10 := sample(x0+1, y0)
			c01 := sample(x0, y0+1)
			c11 := sample(x0+1, y0+1)
			mix := func(a, b, c, d uint8) uint8 {
				top := float64(a)*(1-fx) + float64(b)*fx
				bottom := float64(c)*(1-fx) + float64(d)*fx
				value := top*(1-fy) + bottom*fy
				if value < 0 {
					value = 0
				}
				if value > 255 {
					value = 255
				}
				return uint8(math.Round(value))
			}
			offset := y*dst.Stride + x*4
			dst.Pix[offset] = mix(c00.R, c10.R, c01.R, c11.R)
			dst.Pix[offset+1] = mix(c00.G, c10.G, c01.G, c11.G)
			dst.Pix[offset+2] = mix(c00.B, c10.B, c01.B, c11.B)
			dst.Pix[offset+3] = mix(c00.A, c10.A, c01.A, c11.A)
		}
	}
	return dst
}

// Keep gif registered for image.Decode of GIF icons.
var _ = gif.Decode
