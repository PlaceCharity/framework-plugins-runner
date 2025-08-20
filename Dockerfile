# TODO: pin this better
FROM oven/bun:1 AS base
RUN apt-get -y update
RUN apt install -y git

FROM base AS builder
COPY . /app
WORKDIR /app
CMD [ "bun", "builder/index.ts" ]