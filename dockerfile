FROM node:20

WORKDIR /usr/share/be

COPY package.json yarn.lock ./

RUN yarn install --frozen-lockfile

COPY prisma ./prisma

COPY .env ./

RUN yarn prisma generate

COPY . .

RUN yarn build

CMD ["yarn", "start:prod"]



