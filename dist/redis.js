"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const redis_1 = require("redis");
const client = (0, redis_1.createClient)({
    url: process.env.REDIS_URL || 'redis://localhost:6379',
    socket: {
        keepAlive: true,
        reconnectStrategy: (retries) => Math.min(retries * 50, 500)
    }
});
client.on('error', (err) => console.log('Redis Client Error', err));
client.on('connect', () => console.log('Redis connected'));
client.on('ready', () => console.log('Redis ready'));
// Connect once when the app starts
client.connect().catch(console.error);
exports.default = client;
