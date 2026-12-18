/* Hand-checked details for films nominated on the jury page (posters: TMDB). Keyed by the Japanese title as nominated.
   Add a film here to give it a TMDB poster, translated director name, corrected year/country or a version tag. */
(function () {
const TM = 'https://image.tmdb.org/t/p/w500/';
const D4 = (ja, en, zt, zs) => ({ ja, en, 'zh-Hant': zt, 'zh-Hans': zs });
const EDWARD_YANG = D4('エドワード・ヤン', 'Edward Yang', '楊德昌', '杨德昌');
window.FILM_DETAILS = {
  '日泰食堂': { orig: '日泰小食 Another Home', year: 2024, img: TM + 'puKvmeT0mL65SVyMBHpgENoQSin.jpg',
    dir: D4('フランキー・シン', 'Frankie Sin', '冼澔楊', '冼澔杨'), country: D4('台湾・香港・フランス', 'Taiwan, Hong Kong, France', '台灣、香港、法國', '台湾、香港、法国') },
  '原爆資料館 語り継ぐものたち': { orig: 'A-Bomb Museum', year: 2025, img: TM + '4FTWfmBOY0xOhea8yIwzM8gj4HE.jpg',
    dir: D4('立川直樹', 'Naoki Tachikawa', '立川直樹', '立川直树'), country: D4('日本', 'Japan', '日本', '日本') },
  'ヤンヤン 夏の想い出': { orig: '一一 Yi Yi', year: 2000, img: TM + '1XLWS4vKTuZsO1lJZSe7jpykNSh.jpg',
    dir: EDWARD_YANG, country: D4('台湾・日本', 'Taiwan, Japan', '台灣、日本', '台湾、日本') },
  '勝手にしやがれ': { orig: 'À bout de souffle', year: 1960, img: TM + 'm7iaC1sPwRjabsfjsKsfkB9Kqux.jpg',
    dir: D4('ジャン＝リュック・ゴダール', 'Jean-Luc Godard', '尚盧·高達', '让-吕克·戈达尔'), country: D4('フランス', 'France', '法國', '法国') },
  '海辺の一日': { orig: '海灘的一天 That Day, on the Beach', year: 1983, img: TM + 'b7Lou53XmZsrqZKmO5UdOXo9JeE.jpg',
    dir: EDWARD_YANG, country: D4('台湾', 'Taiwan', '台灣', '台湾'), tag: D4('4Kレストア版', '4K restoration', '4K數位修復版', '4K数位修复版') },
  '白夜（1971）': { jp: '白夜', orig: "Quatre nuits d'un rêveur", year: 1971, img: TM + 'kYLXWA4YqIpXREIjnwD7rmSOYxU.jpg',
    dir: D4('ロベール・ブレッソン', 'Robert Bresson', '羅伯·布列松', '罗贝尔·布列松'), country: D4('フランス・イタリア', 'France, Italy', '法國、義大利', '法国、意大利') },
};
})();
