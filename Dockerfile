# 七色光 · 儿童成长档案管理系统
# 适配 Hugging Face Docker Space：监听 7860、容器以 uid 1000 非 root 运行。
# 镜像内不含任何真实个人信息或密钥；管理员密码等通过环境变量注入。
FROM node:20-bookworm-slim
WORKDIR /app

# better-sqlite3 原生模块构建依赖
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

# HF Space 容器以 uid 1000 运行：建同 uid 用户，并保证 /app（含数据目录）可写
RUN useradd --create-home --uid 1000 appuser \
    && mkdir -p /app/data \
    && chown -R appuser:appuser /app
ENV HOME=/home/appuser

COPY --chown=appuser:appuser package*.json ./
USER appuser
RUN npm install --omit=dev && npm cache clean --force
COPY --chown=appuser:appuser server.js ./
COPY --chown=appuser:appuser public ./public

# PORT 可被环境变量覆盖（HF app_port 与此保持 7860 一致）；
# DATA_DIR 为数据目录（库文件为 $DATA_DIR/app.db），正式部署请指向持久卷；
# SEED_DEMO=true 仅为演示 Space 默认种入虚构演示数据，正式上线必须改为 false。
ENV NODE_ENV=production PORT=7860 DATA_DIR=/app/data SEED_DEMO=true
VOLUME ["/app/data"]
EXPOSE 7860
CMD ["node", "server.js"]
