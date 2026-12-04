import base64, csv, io, sys
B = 'https://zhengnetlab.github.io/ottobook-audio/a/diag/'
local = sys.argv[1]
b64 = base64.b64encode(open(local + '/v1-mp3-24k.mp3', 'rb').read()).decode()
cases = [
    ('1 MP3 24kHz 32k（现在的格式）', f"<audio controls src='{B}v1-mp3-24k.mp3'></audio>"),
    ('2 同上 + preload=auto', f"<audio controls preload='auto' src='{B}v1-mp3-24k.mp3'></audio>"),
    ('3 MP3 44.1kHz 64k', f"<audio controls src='{B}v2-mp3-44k.mp3'></audio>"),
    ('4 AAC (.m4a)', f"<audio controls src='{B}v3-aac.m4a'></audio>"),
    ('5 Opus (.ogg)', f"<audio controls src='{B}v4-opus.ogg'></audio>"),
    ('6 WAV', f"<audio controls src='{B}v5.wav'></audio>"),
    ('7 MP3 嵌入卡片（不联网）', f"<audio controls src='data:audio/mpeg;base64,{b64}'></audio>"),
]
head = ['#html:true', '#notetype:Basic', '#tags column:3', '#deck column:4', '#guid column:5']
rows = [[f'诊断 {n}<br>{a}', '应读满约 11 秒：One … ten, Die Frau sieht heute sehr müde aus.',
         'epub-anki 音频诊断', 'Otto生词::音频诊断', f'ea-diag-{i:02d}'] for i, (n, a) in enumerate(cases, 1)]
open('audio-test/anki-audio-diag.tsv', 'w', encoding='utf-8', newline='').write(
    '\n'.join(['#separator:tab', *head, *('\t'.join(r) for r in rows)]) + '\n')
buf = io.StringIO(); csv.writer(buf, quoting=csv.QUOTE_ALL, lineterminator='\n').writerows(rows)
open('audio-test/anki-audio-diag.csv', 'w', encoding='utf-8', newline='').write(
    '\n'.join(['#separator:comma', *head]) + '\n' + buf.getvalue())
