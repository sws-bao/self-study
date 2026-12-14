r"""
StudyFlow – chuyển Excel bài giảng -> data/data.js

Cách dùng:  python tools/build_data.py              (đọc *.xlsx trong thư mục excel/)
            python tools/build_data.py D:\BaiGiang   (đọc thư mục khác)
Chỉ dùng thư viện chuẩn của Python (>= 3.8).

Những gì được chuyển sang web:
  * Nội dung các sheet bài học (B01.., D01..): tiêu đề, mục tiêu, bảng, đoạn giải thích.
  * Ô có Data Validation dạng danh sách (dropdown)  -> ô chọn trên web.
  * Ô được công thức so sánh với đáp án (vd: IF(G40="B",...), IF(G40=N40,...),
    SUMPRODUCT((G40:G43=N40:N43)*1)) -> bài tập tự chấm, đáp án lấy từ công thức / ô đáp án.
  * Cột / dòng bị ẩn trong Excel không hiển thị (nhưng vẫn dùng để lấy đáp án).
  * Sheet Từ vựng / Kanji -> flashcard, trắc nghiệm, danh sách từ.
  * Sheet Theo dõi / Error Log -> bảng nhập liệu trên web.
  * Các sheet hướng dẫn / lộ trình / lịch học -> trang Lộ trình.
"""
import zipfile, re, json, os, sys, glob
import xml.etree.ElementTree as ET

NS = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
      'r': 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
      'pr': 'http://schemas.openxmlformats.org/package/2006/relationships'}
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ORDER = ['N5', 'N4', 'N3', 'N2', 'TOEIC']
LESSON_RE = re.compile(r'[BD]\d{2,3}')
SKIP_SHEETS = re.compile(r'^m[ụu]c l[ụu]c$', re.I)
TRACKER_RE = re.compile(r'theo dõi|error|nhật ký|log|kết quả', re.I)
VOCAB_RE = re.compile(r'^(từ vựng|kanji|vocab)', re.I)


# ---------------------------------------------------------------- tiện ích ô
def col2n(c):
    n = 0
    for ch in c:
        n = n * 26 + ord(ch) - 64
    return n


def n2col(n):
    s = ''
    while n:
        n, r = divmod(n - 1, 26)
        s = chr(65 + r) + s
    return s


def split_ref(ref):
    m = re.match(r'\$?([A-Z]{1,3})\$?(\d+)$', ref)
    return (m.group(1), int(m.group(2))) if m else (None, None)


def expand(sqref, max_row=5000):
    out = []
    for part in sqref.split():
        if ':' in part:
            a, b = part.split(':')
            c1, r1 = split_ref(a)
            c2, r2 = split_ref(b)
            if not c1 or not c2:
                continue
            r2 = min(r2, max_row)
            for r in range(r1, r2 + 1):
                for c in range(col2n(c1), col2n(c2) + 1):
                    out.append(f'{n2col(c)}{r}')
        else:
            c, r = split_ref(part)
            if c:
                out.append(f'{c}{r}')
    return out


REF_TOKEN = re.compile(r'("(?:[^"]|"")*")|((?:\'[^\']+\'|[A-Za-z_][\w\.]*)!)?(\$?)([A-Z]{1,3})(\$?)(\d+)(?![\w(])')


def shift_formula(f, dr, dc):
    """Dịch các tham chiếu tương đối của shared formula."""
    def rep(m):
        if m.group(1):
            return m.group(1)
        sheet, dcol, col, drow, row = m.group(2) or '', m.group(3), m.group(4), m.group(5), m.group(6)
        if not dcol:
            col = n2col(col2n(col) + dc)
        if not drow:
            row = str(int(row) + dr)
        return f'{sheet}{dcol}{col}{drow}{row}'
    return REF_TOKEN.sub(rep, f)


# ---------------------------------------------------------------- đọc workbook
def read_book(path):
    z = zipfile.ZipFile(path)
    names = z.namelist()
    ss = []
    if 'xl/sharedStrings.xml' in names:
        ss = [''.join(t.text or '' for t in si.findall('.//m:t', NS))
              for si in ET.fromstring(z.read('xl/sharedStrings.xml')).findall('m:si', NS)]
    rels = {r.get('Id'): r.get('Target') for r in
            ET.fromstring(z.read('xl/_rels/workbook.xml.rels')).findall('pr:Relationship', NS)}
    wb = ET.fromstring(z.read('xl/workbook.xml'))
    defined = {}
    for d in wb.findall('m:definedNames/m:definedName', NS):
        defined[d.get('name')] = (d.text or '').strip()

    book = {}
    for s in wb.findall('m:sheets/m:sheet', NS):
        target = rels.get(s.get('{%s}id' % NS['r']), '').lstrip('/')
        part = target if target.startswith('xl/') else 'xl/' + target
        if part not in names:
            continue
        root = ET.fromstring(z.read(part))
        hidden_cols = set()
        for col in root.findall('m:cols/m:col', NS):
            if col.get('hidden') in ('1', 'true'):
                for c in range(int(col.get('min')), int(col.get('max')) + 1):
                    hidden_cols.add(n2col(c))
        values, formulas, hidden_rows, shared = {}, {}, set(), {}
        for row in root.findall('.//m:sheetData/m:row', NS):
            rn = int(row.get('r'))
            if row.get('hidden') in ('1', 'true'):
                hidden_rows.add(rn)
            for c in row.findall('m:c', NS):
                ref = c.get('r')
                fe = c.find('m:f', NS)
                if fe is not None:
                    ftext = fe.text or ''
                    if fe.get('t') == 'shared':
                        si = fe.get('si')
                        if ftext:
                            shared[si] = (ftext, ref)
                        elif si in shared:
                            base, bref = shared[si]
                            bc, br = split_ref(bref)
                            cc, cr = split_ref(ref)
                            ftext = shift_formula(base, cr - br, col2n(cc) - col2n(bc))
                    formulas[ref] = ftext
                    continue                      # ô công thức: không hiển thị giá trị tính sẵn
                if c.get('t') == 'e':
                    continue
                v, inline = c.find('m:v', NS), c.find('m:is', NS)
                if v is not None:
                    t = v.text or ''
                elif inline is not None:
                    t = ''.join(x.text or '' for x in inline.findall('.//m:t', NS))
                else:
                    continue
                if c.get('t') == 's' and t:
                    t = ss[int(t)]
                if re.fullmatch(r'-?\d+\.0', t):
                    t = t[:-2]
                if str(t).strip():
                    values[ref] = t
        validations = []
        for dv in root.iter('{%s}dataValidation' % NS['m']):
            if dv.get('type') != 'list':
                continue
            f1 = dv.find('m:formula1', NS)
            validations.append((dv.get('sqref', ''), (f1.text or '') if f1 is not None else ''))
        # Data validation dạng mở rộng (x14)
        for dv in root.iter():
            if dv.tag.endswith('}dataValidation') and dv.tag != '{%s}dataValidation' % NS['m'] and dv.get('type') == 'list':
                f = next((e for e in dv.iter() if e.tag.endswith('}f')), None)
                sq = next((e for e in dv.iter() if e.tag.endswith('}sqref')), None)
                if f is not None and sq is not None:
                    validations.append((sq.text or '', f.text or ''))
        book[s.get('name')] = dict(values=values, formulas=formulas, hidden_cols=hidden_cols,
                                   hidden_rows=hidden_rows, validations=validations)
    return book, defined


def resolve_range(book, defined, sheet, expr):
    expr = expr.strip().lstrip('=')
    if expr in defined:
        expr = defined[expr]
    m = re.match(r"^(?:'?([^'!]+)'?!)?(\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?)$", expr)
    if not m:
        return []
    sh = book.get(m.group(1) or sheet)
    if not sh:
        return []
    return [sh['values'][r] for r in expand(m.group(2).replace('$', '')) if r in sh['values']]


OPERAND = r'(?:[A-Z]+\(\s*)*(?:("(?:[^"]|"")*")|((?:\'[^\']+\'|[A-Za-z_][\w\.]*)!)?\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?)(?:\s*(?:,[^()=]*)?\))*'
COMPARE = re.compile(OPERAND + r'\s*(?<![<>])=(?!=)\s*' + OPERAND)


def find_answers(book, sheet_name):
    """Trả về {ô nhập: đáp án} suy ra từ công thức chấm điểm."""
    sh = book[sheet_name]
    answers = {}

    def side(lit, sheet, c1, r1, c2, r2):
        if lit is not None:
            return ('lit', lit[1:-1].replace('""', '"'))
        if not c1:
            return None
        refs = expand(f'{c1}{r1}:{c2}{r2}') if c2 else [f'{c1}{r1}']
        tgt = sheet.rstrip('!').strip("'") if sheet else sheet_name
        return ('ref', tgt, refs)

    for ref, f in sh['formulas'].items():
        for m in COMPARE.finditer(f):
            g = m.groups()
            a, b = side(*g[0:6]), side(*g[6:12])
            if not a or not b:
                continue
            for x, y in ((a, b), (b, a)):
                if x[0] != 'ref' or x[1] != sheet_name:
                    continue
                if y[0] == 'lit':
                    if y[1] == '' or len(x[2]) != 1:
                        continue
                    cell = x[2][0]
                    if cell not in sh['values']:
                        answers.setdefault(cell, y[1])
                else:
                    other = book.get(y[1])
                    if not other or len(x[2]) != len(y[2]):
                        continue
                    for i, cell in zip(x[2], y[2]):
                        if i not in sh['values'] and cell in other['values'] and \
                                (y[1] != sheet_name or i != cell):
                            answers.setdefault(i, other['values'][cell])
    # Loại trường hợp nhận nhầm: ô "đáp án" thật ra là ô người dùng nhập
    return answers


def sheet_payload(book, defined, name, min_row=1, with_inputs=True):
    sh = book[name]
    inputs = {}
    if with_inputs:
        for sq, f1 in sh['validations']:
            f1 = f1.strip()
            if f1.startswith('"'):
                opts = [o.strip() for o in f1.strip('"').split(',') if o.strip()]
            else:
                opts = resolve_range(book, defined, name, f1)
            if not opts:
                continue
            for ref in expand(sq):
                c, r = split_ref(ref)
                if r >= min_row and ref not in sh['values'] and c not in sh['hidden_cols']:
                    inputs[ref] = {'o': opts}
        for ref, ans in find_answers(book, name).items():
            c, r = split_ref(ref)
            if r >= min_row and c not in sh['hidden_cols']:
                inputs.setdefault(ref, {})['a'] = ans
    rows = {}
    for ref, v in sh['values'].items():
        c, r = split_ref(ref)
        if r < min_row or r in sh['hidden_rows'] or c in sh['hidden_cols']:
            continue
        rows.setdefault(r, {})[c] = v
    for ref in inputs:
        c, r = split_ref(ref)
        rows.setdefault(r, {})
    out_rows = [{'n': r, 'c': dict(sorted(cells.items(), key=lambda kv: col2n(kv[0])))}
                for r, cells in sorted(rows.items())]
    return out_rows, inputs


def course_id(filename):
    up = filename.upper()
    if 'TOEIC' in up:
        return 'TOEIC'
    m = re.search(r'N[2-5]', up)
    return m.group() if m else None


def build_course(path, cid):
    book, defined = read_book(path)
    lessons, sheets = [], []
    for name, sh in book.items():
        if LESSON_RE.fullmatch(name):
            v = sh['values']
            title = v.get('B1') or next((v[k] for k in ('A1', 'C1') if k in v), name)
            objective = v.get('B2', '')
            rows, inputs = sheet_payload(book, defined, name, min_row=6)
            lessons.append({'id': name, 'title': title, 'objective': objective, 'rows': rows, 'inputs': inputs})
        elif not SKIP_SHEETS.match(name.strip()):
            kind = 'vocab' if VOCAB_RE.match(name) else 'tracker' if TRACKER_RE.search(name) else 'guide'
            rows, inputs = sheet_payload(book, defined, name, with_inputs=kind != 'vocab')
            if rows:
                sheets.append({'name': name, 'kind': kind, 'rows': rows, 'inputs': inputs})
    lessons.sort(key=lambda x: int(x['id'][1:]))
    return {'id': cid, 'name': 'TOEIC 785 → 850' if cid == 'TOEIC' else 'Tiếng Nhật ' + cid,
            'source': os.path.basename(path), 'lessons': lessons, 'sheets': sheets}


def main():
    src = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'excel')
    files = [f for f in glob.glob(os.path.join(src, '*.xlsx')) if not os.path.basename(f).startswith('~$')]
    if not files:
        sys.exit(f'Không tìm thấy file .xlsx trong: {src}')
    data = {}
    for f in sorted(files):
        cid = course_id(os.path.basename(f))
        if not cid:
            print('  Bỏ qua (không nhận ra khóa học):', os.path.basename(f))
            continue
        c = build_course(f, cid)
        data[cid] = c
        n_in = sum(len(l['inputs']) for l in c['lessons'])
        n_ans = sum(1 for l in c['lessons'] for i in l['inputs'].values() if 'a' in i)
        print(f'  {cid:6} {len(c["lessons"]):3} bài | {n_in:4} ô tương tác | {n_ans:4} câu tự chấm | '
              f'sheet: {", ".join(s["name"] + "(" + s["kind"] + ")" for s in c["sheets"])}')
        if n_in and not n_ans:
            print('         ! Có ô chọn nhưng không tìm thấy công thức chấm điểm -> bài tập sẽ ở dạng tự đánh dấu.')
    missing = [c for c in ORDER if c not in data]
    if missing:
        print('  ! Thiếu khóa:', ', '.join(missing), '(web vẫn chạy với các khóa đã có)')
    os.makedirs(os.path.join(ROOT, 'data'), exist_ok=True)
    out = os.path.join(ROOT, 'data', 'data.js')
    with open(out, 'w', encoding='utf-8') as fh:
        fh.write('window.STUDY_DATA=' + json.dumps({c: data[c] for c in ORDER if c in data},
                                                    ensure_ascii=False, separators=(',', ':')) + ';')
    print(f'Đã tạo {out} ({os.path.getsize(out) / 1024 / 1024:.1f} MB)')


if __name__ == '__main__':
    main()
