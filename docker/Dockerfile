# docs-press の実行環境。導入先に Node（Node.js）を入れなくてよいように、node_modules もこのイメージに入れる。
# 版は LTS（Long Term Support）版にする。
FROM node:24-slim

# node_modules は /opt/docs-press に入れ、docs-press のソース（導入先の submodule）は docker_run.sh で
# /opt/docs-press/app にマウントする。Node はファイルの場所から親のフォルダへ順に node_modules を探すので、
# 手元に node_modules がなくても /opt/docs-press/node_modules が使われる。
WORKDIR /opt/docs-press
COPY package.json package-lock.json .npmrc ./
RUN npm ci --no-audit --no-fund \
 && npm cache clean --force

ENV PATH="/opt/docs-press/node_modules/.bin:$PATH"
