# 生マイク（Chrome拡張機能）

選んだサイトで、Chromeがマイクに自動でかけるノイズ抑制・自動音量調整・エコー除去を外す。
初期状態で X（x.com）とニセモノAI（nisemono-ai.pages.dev）が有効。

## 入れ方

1. このフォルダを、今後動かさない場所に置く（消すと拡張機能も消える）
2. `chrome://extensions` を開き、右上の「デベロッパー モード」をオンにする
3. 「パッケージ化されていない拡張機能を読み込む」でこのフォルダを選ぶ
4. 開いていた対象サイトのタブを再読み込みする

ほかのサイトでは、そのサイトを開いて拡張機能のアイコンを押し、一番上のチェックを入れる。

## 仕組み

- `background.js` が、有効なサイトにだけ `flags/*.js` と `patch.js` を登録する
- `patch.js` がページより先に動き、`getUserMedia` と `applyConstraints` の指定を書き換える
- 加工を外すとChromeは `channelCount: 1` を無視して2chで渡す（Chrome 159で確認）。入力1だけのマイクが左耳からしか鳴らなくなるため、Web Audioで1chにまとめる
- 音声の保存や外部への送信はしない

## 経緯

2026-12-25、SSL 2 + Aston Spirit で声がうねり、小さくなる症状を計測した。「あー」と伸ばした声の低下は、加工なしで約10dB、加工ありで約19dB。

## 参考

着想: [disable-autogain-control-extension](https://github.com/joeywatts/disable-autogain-control-extension)（MIT License, Copyright (c) 2021 Joseph Watts）。自動音量調整のみ対応で、現在のChromeでは動かない Manifest V2 のため、新しく書いた。
