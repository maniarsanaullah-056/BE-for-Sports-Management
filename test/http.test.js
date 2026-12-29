import { test, expect } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../app.js';
import { readConfig } from '../src/config/env.js';
import { ApiError } from '../src/utils/http.js';

const origin = 'http://localhost:3000';
const config = readConfig({ MONGODB_URI:'mongodb://localhost:27017', JWT_SECRET:'isolated-test-secret-not-for-production-12345' });
const admin = { id:'1', name:'Admin', email:'admin@example.com', role:'admin' };
const auth = {
  login: async input => {
    if (input.email !== admin.email || input.password !== 'correct') throw new ApiError(401,'INVALID_CREDENTIALS','Invalid email or password.');
    return { token:'test-token', expiresAt:new Date(Date.now()+60000), admin };
  },
  authenticate: async token => {
    if (token !== 'test-token') throw new ApiError(401,'UNAUTHORIZED','Sign in required.');
    return admin;
  },
  publicAdmin: actor => actor,
  logout: async () => {},
  changePassword: async () => {},
};
const server = () => createApp({config,auth,checkDatabase: async ()=>false});
test('config and API contract independently of the database', async () => {
  expect(config.origins).toEqual([origin]);
  expect(() => readConfig({MONGODB_URI:'mongodb://localhost',JWT_SECRET:'short'})).toThrow();
  const app = server();
  expect((await request(app).get('/api/v1/health/live')).body).toEqual({success:true,data:{status:'ok'}});
  expect((await request(app).get('/api/v1/health')).status).toBe(503);
  expect((await request(app).post('/api/v1/auth/signup').set('Origin',origin).send({})).status).toBe(404);
  expect((await request(app).get('/api/v1/admin/bookings')).status).toBe(401);
});
test('strict validation, origin, login cookie and session guards', async () => {
  const app = server();
  const post = (body, from=origin) => request(app).post('/api/v1/auth/login').set('Origin',from).send(body);
  expect((await post({email:{$ne:null},password:'correct'})).status).toBe(400);
  expect((await post({email:admin.email,password:'correct',role:'admin'})).status).toBe(400);
  expect((await post({email:admin.email,password:'correct'},'https://evil.example')).status).toBe(403);
  expect((await post({email:admin.email,password:'wrong'})).status).toBe(401);
  const result=await post({email:admin.email,password:'correct'});
  expect(result.status).toBe(200);
  expect(result.body).toEqual({success:true,data:admin});
  expect(result.headers['set-cookie'][0]).toMatch(/HttpOnly/);
  expect(result.headers['access-control-allow-credentials']).toBe('true');
  expect((await request(app).get('/api/v1/auth/me')).status).toBe(401);
  expect((await request(app).get('/api/v1/auth/me').set('Cookie','sports_admin_session_v2=test-token')).body.data).toEqual(admin);
});
