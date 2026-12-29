import { beforeAll, afterAll, test, expect } from '@jest/globals';
import request from 'supertest';
import bcrypt from 'bcrypt';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { readConfig } from '../src/config/env.js';
import { connectDatabase } from '../src/config/database.js';
import { initModels } from '../src/models/index.js';
import { createAuthService } from '../src/services/auth.js';
import { createApp } from '../app.js';

const origin = 'http://localhost:3000';
const original = 'OriginalPass!123';
const updated = 'ChangedPass!456';
const email = 'isolated@example.com';
let repl, db, models, app, config;
const endpoint = p => '/api/v1/' + p;
const login = (password = original) => request(app).post(endpoint('auth/login')).set('Origin', origin).send({ email, password });
const cookie = res => res.headers['set-cookie'][0].split(';')[0];
beforeAll(async () => {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' },
    binary: { downloadDir: process.env.MONGOMS_DOWNLOAD_DIR || join(tmpdir(), 'sports-mongo-binaries') } });
  config = readConfig({ NODE_ENV: 'test', MONGODB_URI: repl.getUri(), MONGODB_DB_NAME: 'sports_phase1_test',
    JWT_SECRET: 'isolated-test-secret-not-for-production-12345', BCRYPT_ROUNDS: '10' });
  db = await connectDatabase(config);
  models = await initModels(db);
  await models.Admin.create({ email, name: 'Isolated Admin', passwordHash: await bcrypt.hash(original, 10) });
  app = createApp({ config, auth: await createAuthService(db, models, config), checkDatabase: async () => true });
}, 180000);
afterAll(async () => {
  if (db) await db.close();
  if (repl) await repl.stop();
}, 30000);

test('config rejects insecure production origin and weak secret', () => {
  expect(() => readConfig({ NODE_ENV: 'production', MONGODB_URI: 'mongodb://localhost', JWT_SECRET: 'short' })).toThrow();
  expect(config.origins).toEqual([origin]);
});
test('liveness, readiness, response envelope, and no public signup', async () => {
  expect((await request(app).get(endpoint('health/live'))).body).toEqual({success:true,data:{status:'ok'}});
  expect((await request(app).get(endpoint('health'))).body.data.database).toBe('ready');
  const signup = await request(app).post(endpoint('auth/signup')).set('Origin', origin).send({});
  expect(signup.status).toBe(404);
  expect(signup.body.error.code).toBe('NOT_FOUND');
});
test('one admin, no hash exposed, invalid authentication and injection fail', async () => {
  await expect(models.Admin.create({ email:'second@example.com',name:'Second',passwordHash:'not-used' })).rejects.toMatchObject({ code:11000 });
  expect((await request(app).get(endpoint('auth/me'))).status).toBe(401);
  expect((await login('wrong')).status).toBe(401);
  expect((await request(app).post(endpoint('auth/login')).set('Origin',origin).send({ email:{$ne:null},password:original })).status).toBe(400);
  expect((await request(app).post(endpoint('auth/login')).set('Origin',origin).send({email,password:original,role:'super_admin'})).status).toBe(400);
});
test('blocked origin, credentialed CORS preflight, allowed login cookie', async () => {
  const bad = await request(app).post(endpoint('auth/login')).set('Origin','https://evil.example').send({email,password:original});
  expect(bad.status).toBe(403);
  const preflight = await request(app).options(endpoint('auth/login')).set('Origin',origin).set('Access-Control-Request-Method','POST');
  expect(preflight.status).toBe(204);
  expect(preflight.headers['access-control-allow-credentials']).toBe('true');
  const result = await login();
  expect(result.status).toBe(200);
  expect(result.body.data).toMatchObject({email,role:'admin'});
  expect(result.body.data).not.toHaveProperty('passwordHash');
  expect(result.body).not.toHaveProperty('token');
  expect(result.headers['set-cookie'][0]).toMatch(/HttpOnly/);
  expect(result.headers['set-cookie'][0]).toMatch(/SameSite=Lax/);
  const token = cookie(result);
  expect((await request(app).get(endpoint('auth/me')).set('Cookie',token)).body.data.email).toBe(email);
  expect((await request(app).post(endpoint('auth/logout')).set('Origin',origin).set('Cookie',token)).status).toBe(200);
  expect((await request(app).get(endpoint('auth/me')).set('Cookie',token)).status).toBe(401);
});
test('password change revokes all sessions and rejects old credentials', async () => {
  const a = cookie(await login()), b = cookie(await login());
  const change = await request(app).patch(endpoint('auth/password')).set('Cookie',a).set('Origin',origin)
    .send({currentPassword:original,newPassword:updated});
  expect(change.status).toBe(200);
  for (const token of [a,b]) expect((await request(app).get(endpoint('auth/me')).set('Cookie',token)).status).toBe(401);
  expect((await login()).status).toBe(401);
  expect((await login(updated)).status).toBe(200);
  expect(await models.AuditLog.countDocuments({action:'auth.password_changed'})).toBe(1);
});
test('production cookie is Secure and login limit rejects repeated attempts', async () => {
  const production = {...config, production:true, origins:['https://sports.example']};
  const prodApp = createApp({config:production,auth:await createAuthService(db,models,production),checkDatabase:async()=>true});
  const call = () => request(prodApp).post(endpoint('auth/login')).set('Origin','https://sports.example').send({email,password:updated});
  const result = await call();
  expect(result.headers['set-cookie'][0]).toMatch(/Secure/);
  for (let i=0;i<9;i++) expect((await call()).status).toBe(200);
  expect((await call()).status).toBe(429);
}, 30000);
