FROM node:22-alpine
WORKDIR /app
COPY . .
ENV COMPANION_DATA=/data PORT=8787
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8787
CMD ["node","server.js"]
