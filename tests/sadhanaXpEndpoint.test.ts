import test from 'node:test';
import assert from 'node:assert/strict';
import { createNetlifySadhanaXpHandler } from '../netlify/functions/sadhana-xp';
test('Netlify XP endpoint remains disabled and performs no database operation', async () => {
  const handler = createNetlifySadhanaXpHandler({});
  const response = await handler({httpMethod:'GET',path:'/.netlify/functions/sadhana-xp/v1/report',headers:{},queryStringParameters:{},body:null,isBase64Encoded:false}, {} as any) as any;
  assert.equal(response.statusCode,503);
  assert.equal(JSON.parse(response.body).code,'XP_INTEGRATION_NOT_ENABLED');
  const diagnostic = await handler({httpMethod:'GET',path:'/.netlify/functions/sadhana-xp/v1/diagnostic',headers:{},queryStringParameters:{},body:null,isBase64Encoded:false}, {} as any) as any;
  assert.equal(diagnostic.statusCode,404);
  assert.equal(JSON.parse(diagnostic.body).code,'DIAGNOSTIC_NOT_AVAILABLE');
});

test('Phase 2 code gate keeps XP disabled even if the deployment env flag is on', async () => {
  const handler = createNetlifySadhanaXpHandler({ SADHANA_XP_API_ENABLED: 'true' } as NodeJS.ProcessEnv);
  const response = await handler({httpMethod:'GET',path:'/.netlify/functions/sadhana-xp/v1/report',headers:{},queryStringParameters:{},body:null,isBase64Encoded:false}, {} as any) as any;
  assert.equal(response.statusCode,503);
  assert.equal(JSON.parse(response.body).code,'XP_INTEGRATION_NOT_ENABLED');
});
