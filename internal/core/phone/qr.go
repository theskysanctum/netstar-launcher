package phone

import (
	"encoding/base64"
	"errors"
	"fmt"
	"math"
	"strings"
)

// A small QR Code encoder, byte mode, error correction level M, for the two
// pairing links shown in Settings → Devices. It follows the layout and mask
// rules of the QR standard (ISO/IEC 18004). Versions 1 to 40 are supported.

var qrTotalCodewords = [41]int{
	0,
	26, 44, 70, 100, 134, 172, 196, 242, 292, 346,
	404, 466, 532, 581, 655, 733, 815, 901, 991, 1085,
	1156, 1258, 1364, 1474, 1588, 1706, 1828, 1921, 2051, 2185,
	2323, 2465, 2611, 2761, 2876, 3034, 3196, 3362, 3532, 3706,
}

// Blocks and total error correction codewords for level M, by version.
var qrBlocks = [41]int{
	0,
	1, 1, 1, 2, 2, 4, 4, 4, 5, 5,
	5, 8, 9, 9, 10, 10, 11, 13, 14, 16,
	17, 17, 18, 20, 21, 23, 25, 26, 28, 29,
	31, 33, 35, 37, 38, 40, 43, 45, 47, 49,
}

var qrECCodewords = [41]int{
	0,
	10, 16, 26, 36, 48, 64, 72, 88, 110, 130,
	150, 176, 198, 216, 240, 280, 308, 338, 364, 416,
	442, 476, 504, 560, 588, 644, 700, 728, 784, 812,
	868, 924, 980, 1036, 1064, 1120, 1204, 1260, 1316, 1372,
}

var gfExp [512]byte
var gfLog [256]byte

func init() {
	x := 1
	for i := 0; i < 255; i++ {
		gfExp[i] = byte(x)
		gfLog[x] = byte(i)
		x <<= 1
		if x&0x100 != 0 {
			x ^= 0x11d
		}
	}
	for i := 255; i < 512; i++ {
		gfExp[i] = gfExp[i-255]
	}
}

func gfMul(a, b byte) byte {
	if a == 0 || b == 0 {
		return 0
	}
	return gfExp[int(gfLog[a])+int(gfLog[b])]
}

type bitBuffer struct {
	bits []bool
}

func (b *bitBuffer) put(value, count int) {
	for i := count - 1; i >= 0; i-- {
		b.bits = append(b.bits, ((value>>uint(i))&1) == 1)
	}
}

func bitLength(v int) int {
	n := 0
	for v != 0 {
		n++
		v >>= 1
	}
	return n
}

func qrFormatBits(mask int) int {
	// Error correction level M has the data bits 00.
	data := mask
	d := data << 10
	const g15 = 0x537
	for bitLength(d)-bitLength(g15) >= 0 {
		d ^= g15 << uint(bitLength(d)-bitLength(g15))
	}
	return ((data << 10) | d) ^ 0x5412
}

func qrVersionBits(version int) int {
	const g18 = 0x1f25
	d := version << 12
	for bitLength(d)-bitLength(g18) >= 0 {
		d ^= g18 << uint(bitLength(d)-bitLength(g18))
	}
	return (version << 12) | d
}

func qrVersionForByteLength(n int) (int, error) {
	for v := 1; v <= 40; v++ {
		dataWords := qrTotalCodewords[v] - qrECCodewords[v]
		countBits := 8
		if v >= 10 {
			countBits = 16
		}
		if n*8 <= dataWords*8-4-countBits {
			return v, nil
		}
	}
	return 0, errors.New("the text is too long for a QR code")
}

func qrDataCodewords(data []byte, version int) []byte {
	totalWords := qrTotalCodewords[version]
	dataWords := totalWords - qrECCodewords[version]
	dataBits := dataWords * 8

	var bb bitBuffer
	bb.put(0b0100, 4) // byte mode
	if version >= 10 {
		bb.put(len(data), 16)
	} else {
		bb.put(len(data), 8)
	}
	for _, b := range data {
		bb.put(int(b), 8)
	}
	if len(bb.bits)+4 <= dataBits {
		bb.put(0, 4)
	}
	for len(bb.bits)%8 != 0 {
		bb.bits = append(bb.bits, false)
	}
	out := make([]byte, 0, dataWords)
	for i := 0; i+8 <= len(bb.bits); i += 8 {
		var value byte
		for j := 0; j < 8; j++ {
			if bb.bits[i+j] {
				value |= 1 << uint(7-j)
			}
		}
		out = append(out, value)
	}
	padIndex := 0
	for len(out) < dataWords {
		if padIndex%2 == 0 {
			out = append(out, 0xec)
		} else {
			out = append(out, 0x11)
		}
		padIndex++
	}
	return out
}

func rsGenerator(degree int) []byte {
	poly := []byte{1}
	for i := 0; i < degree; i++ {
		next := make([]byte, len(poly)+1)
		factor := gfExp[i]
		for j, coefficient := range poly {
			next[j] ^= coefficient
			next[j+1] ^= gfMul(coefficient, factor)
		}
		poly = next
	}
	return poly
}

func rsRemainder(data, generator []byte) []byte {
	degree := len(generator) - 1
	rem := make([]byte, degree)
	for _, b := range data {
		factor := b ^ rem[0]
		copy(rem, rem[1:])
		rem[degree-1] = 0
		if factor != 0 {
			for j := 1; j <= degree; j++ {
				rem[j-1] ^= gfMul(generator[j], factor)
			}
		}
	}
	return rem
}

func qrInterleave(data []byte, version int) []byte {
	totalWords := qrTotalCodewords[version]
	ecTotal := qrECCodewords[version]
	dataTotal := totalWords - ecTotal
	blocks := qrBlocks[version]

	blocksInGroup2 := totalWords % blocks
	blocksInGroup1 := blocks - blocksInGroup2
	totalInGroup1 := totalWords / blocks
	dataInGroup1 := dataTotal / blocks
	dataInGroup2 := dataInGroup1 + 1
	ecCount := totalInGroup1 - dataInGroup1
	if ecCount*blocks != ecTotal {
		// The table pairs total error correction codewords with block counts that
		// divide evenly; a mismatch means a table typo.
		ecCount = ecTotal / blocks
	}

	generator := rsGenerator(ecCount)
	dataBlocks := make([][]byte, blocks)
	ecBlocks := make([][]byte, blocks)
	offset := 0
	maxData := 0
	for b := 0; b < blocks; b++ {
		size := dataInGroup1
		if b >= blocksInGroup1 {
			size = dataInGroup2
		}
		if offset+size > len(data) {
			size = len(data) - offset
		}
		dataBlocks[b] = append([]byte(nil), data[offset:offset+size]...)
		ecBlocks[b] = rsRemainder(dataBlocks[b], generator)
		offset += size
		if size > maxData {
			maxData = size
		}
	}

	out := make([]byte, 0, totalWords)
	for i := 0; i < maxData; i++ {
		for b := 0; b < blocks; b++ {
			if i < len(dataBlocks[b]) {
				out = append(out, dataBlocks[b][i])
			}
		}
	}
	for i := 0; i < ecCount; i++ {
		for b := 0; b < blocks; b++ {
			out = append(out, ecBlocks[b][i])
		}
	}
	return out
}

type qrMatrix struct {
	size     int
	dark     []bool
	reserved []bool
}

func newQRMatrix(size int) *qrMatrix {
	return &qrMatrix{size: size, dark: make([]bool, size*size), reserved: make([]bool, size*size)}
}

func (m *qrMatrix) set(row, col int, dark, reserved bool) {
	index := row*m.size + col
	m.dark[index] = dark
	if reserved {
		m.reserved[index] = true
	}
}

func (m *qrMatrix) get(row, col int) bool {
	return m.dark[row*m.size+col]
}

func (m *qrMatrix) xor(row, col int) {
	m.dark[row*m.size+col] = !m.dark[row*m.size+col]
}

func (m *qrMatrix) isReserved(row, col int) bool {
	return m.reserved[row*m.size+col]
}

func qrSetupFinder(m *qrMatrix) {
	size := m.size
	for _, pos := range [][2]int{{0, 0}, {0, size - 7}, {size - 7, 0}} {
		row, col := pos[0], pos[1]
		for r := -1; r <= 7; r++ {
			if row+r <= -1 || size <= row+r {
				continue
			}
			for c := -1; c <= 7; c++ {
				if col+c <= -1 || size <= col+c {
					continue
				}
				finder := (r >= 0 && r <= 6 && (c == 0 || c == 6)) ||
					(c >= 0 && c <= 6 && (r == 0 || r == 6)) ||
					(r >= 2 && r <= 4 && c >= 2 && c <= 4)
				m.set(row+r, col+c, finder, true)
			}
		}
	}
}

func qrSetupTiming(m *qrMatrix) {
	for r := 8; r < m.size-8; r++ {
		value := r%2 == 0
		m.set(r, 6, value, true)
		m.set(6, r, value, true)
	}
}

func qrAlignmentCoords(version int) []int {
	if version == 1 {
		return nil
	}
	posCount := version/7 + 2
	size := 17 + 4*version
	intervals := 26
	if size != 145 {
		intervals = int(math.Ceil(float64(size-13)/float64(2*posCount-2))) * 2
	}
	positions := make([]int, posCount)
	positions[posCount-1] = size - 7
	for i := posCount - 2; i >= 1; i-- {
		positions[i] = positions[i+1] - intervals
	}
	positions[0] = 6
	return positions
}

func qrSetupAlignment(m *qrMatrix, version int) {
	pos := qrAlignmentCoords(version)
	n := len(pos)
	for i := 0; i < n; i++ {
		for j := 0; j < n; j++ {
			if (i == 0 && j == 0) || (i == 0 && j == n-1) || (i == n-1 && j == 0) {
				continue
			}
			row, col := pos[i], pos[j]
			for r := -2; r <= 2; r++ {
				for c := -2; c <= 2; c++ {
					dark := r == -2 || r == 2 || c == -2 || c == 2 || (r == 0 && c == 0)
					m.set(row+r, col+c, dark, true)
				}
			}
		}
	}
}

func qrSetupFormatInfo(m *qrMatrix, mask int) {
	size := m.size
	bits := qrFormatBits(mask)
	for i := 0; i < 15; i++ {
		mod := ((bits >> uint(i)) & 1) == 1
		if i < 6 {
			m.set(i, 8, mod, true)
		} else if i < 8 {
			m.set(i+1, 8, mod, true)
		} else {
			m.set(size-15+i, 8, mod, true)
		}
		if i < 8 {
			m.set(8, size-i-1, mod, true)
		} else if i < 9 {
			m.set(8, 7, mod, true)
		} else {
			m.set(8, 15-i-1, mod, true)
		}
	}
	m.set(size-8, 8, true, true)
}

func qrSetupVersionInfo(m *qrMatrix, version int) {
	size := m.size
	bits := qrVersionBits(version)
	for i := 0; i < 18; i++ {
		row := i / 3
		col := i%3 + size - 11
		mod := ((bits >> uint(i)) & 1) == 1
		m.set(row, col, mod, true)
		m.set(col, row, mod, true)
	}
}

func qrSetupData(m *qrMatrix, data []byte) {
	size := m.size
	inc := -1
	row := size - 1
	bitIndex := 7
	byteIndex := 0
	for col := size - 1; col > 0; col -= 2 {
		if col == 6 {
			col--
		}
		for {
			for c := 0; c < 2; c++ {
				if !m.isReserved(row, col-c) {
					dark := false
					if byteIndex < len(data) {
						dark = ((data[byteIndex] >> uint(bitIndex)) & 1) == 1
					}
					m.set(row, col-c, dark, false)
					bitIndex--
					if bitIndex == -1 {
						byteIndex++
						bitIndex = 7
					}
				}
			}
			row += inc
			if row < 0 || size <= row {
				row -= inc
				inc = -inc
				break
			}
		}
	}
}

func qrMaskAt(pattern, row, col int) bool {
	switch pattern {
	case 0:
		return (row+col)%2 == 0
	case 1:
		return row%2 == 0
	case 2:
		return col%3 == 0
	case 3:
		return (row+col)%3 == 0
	case 4:
		return (row/2+col/3)%2 == 0
	case 5:
		return (row*col)%2+(row*col)%3 == 0
	case 6:
		return ((row*col)%2+(row*col)%3)%2 == 0
	default:
		return ((row*col)%3+(row+col)%2)%2 == 0
	}
}

func qrApplyMask(m *qrMatrix, pattern int) {
	size := m.size
	for col := 0; col < size; col++ {
		for row := 0; row < size; row++ {
			if m.isReserved(row, col) {
				continue
			}
			if qrMaskAt(pattern, row, col) {
				m.xor(row, col)
			}
		}
	}
}

func qrPenaltyN1(m *qrMatrix) int {
	size := m.size
	points := 0
	linePenalty := func(get func(int) bool) {
		last := -1
		count := 0
		flush := func() {
			if count >= 5 {
				points += 3 + count - 5
			}
		}
		for i := 0; i < size; i++ {
			value := 0
			if get(i) {
				value = 1
			}
			if value == last {
				count++
			} else {
				flush()
				last = value
				count = 1
			}
		}
		flush()
	}
	for row := 0; row < size; row++ {
		r := row
		linePenalty(func(i int) bool { return m.get(r, i) })
		linePenalty(func(i int) bool { return m.get(i, r) })
	}
	return points
}

func qrPenaltyN2(m *qrMatrix) int {
	size := m.size
	points := 0
	for row := 0; row < size-1; row++ {
		for col := 0; col < size-1; col++ {
			a := 0
			if m.get(row, col) {
				a = 1
			}
			b := 0
			if m.get(row, col+1) {
				b = 1
			}
			c := 0
			if m.get(row+1, col) {
				c = 1
			}
			d := 0
			if m.get(row+1, col+1) {
				d = 1
			}
			if a+b+c+d == 4 || a+b+c+d == 0 {
				points++
			}
		}
	}
	return points * 3
}

func qrPenaltyN3(m *qrMatrix) int {
	size := m.size
	points := 0
	for row := 0; row < size; row++ {
		bitsCol, bitsRow := 0, 0
		for col := 0; col < size; col++ {
			bitsCol = ((bitsCol << 1) & 0x7ff)
			if m.get(row, col) {
				bitsCol |= 1
			}
			if col >= 10 && (bitsCol == 0x5d0 || bitsCol == 0x05d) {
				points++
			}
			bitsRow = ((bitsRow << 1) & 0x7ff)
			if m.get(col, row) {
				bitsRow |= 1
			}
			if col >= 10 && (bitsRow == 0x5d0 || bitsRow == 0x05d) {
				points++
			}
		}
	}
	return points * 40
}

func qrPenaltyN4(m *qrMatrix) int {
	dark := 0
	for _, bit := range m.dark {
		if bit {
			dark++
		}
	}
	total := len(m.dark)
	k := int(math.Abs(math.Ceil((float64(dark)*100/float64(total))/5) - 10))
	return k * 10
}

func qrPenalty(m *qrMatrix) int {
	return qrPenaltyN1(m) + qrPenaltyN2(m) + qrPenaltyN3(m) + qrPenaltyN4(m)
}

// qrMatrixFor builds the finished module matrix for text, using the smallest
// version that holds it, error correction level M and the best mask.
func qrMatrixFor(text string) (*qrMatrix, int, error) {
	data := []byte(text)
	version, err := qrVersionForByteLength(len(data))
	if err != nil {
		return nil, 0, err
	}
	dataWords := qrDataCodewords(data, version)
	codewords := qrInterleave(dataWords, version)
	size := 17 + 4*version
	m := newQRMatrix(size)
	qrSetupFinder(m)
	qrSetupTiming(m)
	qrSetupAlignment(m, version)
	// Reserve the format information cells with dummy values first, so the
	// data placement steps over them.
	qrSetupFormatInfo(m, 0)
	if version >= 7 {
		qrSetupVersionInfo(m, version)
	}
	qrSetupData(m, codewords)

	bestMask := 0
	bestPenalty := math.MaxInt
	for pattern := 0; pattern < 8; pattern++ {
		qrSetupFormatInfo(m, pattern)
		qrApplyMask(m, pattern)
		penalty := qrPenalty(m)
		qrApplyMask(m, pattern)
		if penalty < bestPenalty {
			bestPenalty = penalty
			bestMask = pattern
		}
	}
	qrApplyMask(m, bestMask)
	qrSetupFormatInfo(m, bestMask)
	return m, version, nil
}

// qrSVG draws the matrix as a black-on-white SVG with a quiet zone of margin
// modules around it.
func qrSVG(text string, margin int) (string, error) {
	if text == "" {
		return "", errors.New("no text to draw")
	}
	m, _, err := qrMatrixFor(text)
	if err != nil {
		return "", err
	}
	if margin < 0 {
		margin = 0
	}
	total := m.size + margin*2
	var path strings.Builder
	darkCount := 0
	for row := 0; row < m.size; row++ {
		for col := 0; col < m.size; col++ {
			if !m.get(row, col) {
				continue
			}
			darkCount++
			fmt.Fprintf(&path, "M%d,%dh1v1h-1z", col+margin, row+margin)
		}
	}
	var svg strings.Builder
	fmt.Fprintf(&svg, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" shape-rendering="crispEdges">`, total, total)
	fmt.Fprintf(&svg, `<rect width="%d" height="%d" fill="#ffffff"/>`, total, total)
	if darkCount > 0 {
		fmt.Fprintf(&svg, `<path d="%s" fill="#000000"/>`, path.String())
	}
	svg.WriteString(`</svg>`)
	return svg.String(), nil
}

// qrDataURL returns the SVG as the data URL the page puts into an <img>.
func qrDataURL(text string) (string, error) {
	svg, err := qrSVG(text, 1)
	if err != nil {
		return "", err
	}
	return "data:image/svg+xml;base64," + base64.StdEncoding.EncodeToString([]byte(svg)), nil
}
