import csv, io
U = 'https://zhengnetlab.github.io/ottobook-audio/a/diag/v1-mp3-24k.mp3'
btn = "style='font-size:1.2em;padding:.4em 1em'"
cases = [
    ('8 JS 播放（new Audio）', f"<button {btn} data-src='{U}' onclick='(window.__a=new Audio(this.dataset.src)).play()'>▶ 播放</button>"),
    ('9 &lt;video&gt; 标签', f"<video controls src='{U}' style='height:3em;width:100%'></video>"),
    ('10 &lt;audio&gt; 正面，无其他内容', f"<audio controls src='{U}'></audio>"),
]
head = ['#html:true', '#notetype:Basic', '#tags column:3', '#deck column:4', '#guid column:5']
rows = [[f'诊断 {n}<br>{a}', '应读满约 11 秒', 'epub-anki 音频诊断', 'Otto生词::音频诊断', f'ea-diag-{i:02d}']
        for i, (n, a) in enumerate(cases, 8)]
open('audio-test/anki-audio-diag2.tsv', 'w', encoding='utf-8', newline='').write(
    '\n'.join(['#separator:tab', *head, *('\t'.join(r) for r in rows)]) + '\n')
