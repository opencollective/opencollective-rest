FROM node:26

WORKDIR /usr/src/rest

# Install dependencies first
COPY package*.json ./
RUN npm install --unsafe-perm

COPY . .

ARG PORT=3000
ENV PORT $PORT

ARG NODE_ENV=production
ENV NODE_ENV $NODE_ENV

ARG API_URL=https://api-staging.opencollective.com
ENV API_URL $API_URL

RUN npm run build

RUN npm prune --production

EXPOSE ${PORT}

CMD [ "npm", "run", "start" ]
