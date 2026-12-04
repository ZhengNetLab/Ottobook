import sys
B = 'https://zhengnetlab.github.io/ottobook-audio/a/'
# 属性用单引号，JS 里不用任何引号：符合"字段里不出现裸双引号"的约定
JS = ("var b=this,a=window.__otto;if(a){a.pause();a.__b.style.opacity=1;window.__otto=null;if(a.__b===b)return}"
      "a=new Audio(b.dataset.src);a.__b=b;window.__otto=a;b.style.opacity=.45;"
      "a.onended=function(){b.style.opacity=1;window.__otto=null};a.play()")
# 颜色全部继承文字颜色（currentColor），夜间模式自动变浅；底色是半透明灰，深浅背景都看得见
STYLE = ("display:inline-flex;align-items:center;justify-content:center;width:1.6em;height:1.6em;"
         "padding:0;margin:0 .15em;vertical-align:-.35em;border:none;border-radius:50%;"
         "background:rgba(128,128,128,.2);color:inherit;cursor:pointer;transition:opacity .15s")
ICON = ("<svg viewBox='0 0 24 24' width='1em' height='1em' fill='currentColor' aria-hidden='true'>"
        "<path d='M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02z"
        "M14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z'/></svg>")
btn = lambda f: f"<button class='otto-audio' title='朗读' data-src='{B}{f}' onclick='{JS}' style='{STYLE}'>{ICON}</button>"
front = 'die Frau ' + btn('test-word.mp3')
back = ("<div>女人；妻子</div><div>Die <b>Frau</b> sieht heute sehr müde aus. " + btn('test-sentence.mp3') +
        "</div><div>长音频：" + btn('diag/v1-mp3-24k.mp3') + "</div>")
assert '"' not in front + back and '\t' not in front + back
head = ['#separator:tab', '#html:true', '#notetype:Basic', '#tags column:3', '#deck column:4', '#guid column:5']
row = [front, back, 'epub-anki 音频测试', 'Otto生词::音频测试', 'ea-audiotest01']
open('audio-test/anki-audio-final.tsv', 'w', encoding='utf-8', newline='').write('\n'.join([*head, '\t'.join(row)]) + '\n')
# 预览页：模仿 Anki 白天/夜间卡片
card = lambda bg, fg: f"<div style='background:{bg};color:{fg};font:20px Arial;text-align:center;padding:24px'>{front}<hr>{back}</div>"
open(sys.argv[1], 'w', encoding='utf-8').write("<meta charset='utf-8'><body style='margin:0'>" +
    card('#fff', '#000') + card('#2c2c2c', '#fff') + card('#000', '#ddd') + "</body>")
