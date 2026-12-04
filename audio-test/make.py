import csv, io
B = 'https://zhengnetlab.github.io/ottobook-audio/a/'
au = lambda f: f"<audio controls src='{B}{f}'></audio>"
front = 'die Frau<br>' + au('test-word.mp3')
back = ("<div>女人；妻子</div><div>Die <b>Frau</b> sieht heute sehr müde aus.</div>" + au('test-sentence.mp3'))
row = [front, back, 'epub-anki 音频测试', 'Otto生词::音频测试', 'ea-audiotest01']
head = ['#html:true', '#notetype:Basic', '#tags column:3', '#deck column:4', '#guid column:5']
open('audio-test/anki-audio-test.tsv', 'w', encoding='utf-8', newline='').write(
    '\n'.join(['#separator:tab', *head, '\t'.join(row)]) + '\n')
buf = io.StringIO(); csv.writer(buf, quoting=csv.QUOTE_ALL, lineterminator='\n').writerow(row)
open('audio-test/anki-audio-test.csv', 'w', encoding='utf-8', newline='').write(
    '\n'.join(['#separator:comma', *head]) + '\n' + buf.getvalue())
