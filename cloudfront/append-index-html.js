// CloudFront Functions（ランタイムは cloudfront-js-2.0、イベントはビューワーリクエスト）のコード。
// フォルダの URL に index.html を付け足して、S3 のオブジェクトのキーに合わせる。設定の手順は README の「S3 + CloudFront への公開」。
//
//   /docs/press/main/api/  →  /docs/press/main/api/index.html
//   /docs/press/main/api   →  /docs/press/main/api/index.html（最後の部分に「.」がないものはフォルダとみなす）
//
// S3 には、VitePress が出力した api/index.html のようなキーしかない。OAC（Origin Access Control）で S3 を読むと、
// S3 のウェブサイトホスティングのように index.html を補ってくれないため、この関数で補う。
// cleanUrls（.html のない URL）は使っていないので、.html は付け足さない。
//
// 同じディストリビューションで配信している、ほかのサイトに効かないよう、docs-press の prefix（例：docs/press/*）だけに効く
// キャッシュビヘイビアに付けること。

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- CloudFront Functions が名前で呼ぶ
function handler(event) {
  var request = event.request;
  var uri = request.uri;
  if (uri.endsWith('/')) {
    request.uri = uri + 'index.html';
  } else if (uri.slice(uri.lastIndexOf('/') + 1).indexOf('.') === -1) {
    request.uri = uri + '/index.html';
  }
  return request;
}
