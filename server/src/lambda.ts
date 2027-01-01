import { DynamoDBClient, ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, DeleteCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { S3Client, HeadObjectCommand, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createApi, type Row, type Store } from './api';

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } });
const s3 = new S3Client({ requestChecksumCalculation: 'WHEN_REQUIRED' });
const TableName = process.env.TABLE!;
const Bucket = process.env.BUCKET!;

const store: Store = {
  get: async (pk, sk) => (await db.send(new GetCommand({ TableName, Key: { pk, sk }, ConsistentRead: true }))).Item as Row | undefined,
  async query(pk, prefix) {
    const out: Row[] = [];
    let start: Record<string, unknown> | undefined;
    do {
      const r = await db.send(new QueryCommand({
        TableName, KeyConditionExpression: 'pk = :p and begins_with(sk, :s)', ExpressionAttributeValues: { ':p': pk, ':s': prefix },
        ProjectionExpression: 'pk, sk, #n, updatedAt, rev', ExpressionAttributeNames: { '#n': 'name' }, ExclusiveStartKey: start,
      }));
      out.push(...((r.Items ?? []) as Row[]));
      start = r.LastEvaluatedKey;
    } while (start);
    return out;
  },
  async put(Item, rev) {
    try {
      await db.send(new PutCommand({
        TableName, Item,
        ...(rev ? { ConditionExpression: 'rev = :r', ExpressionAttributeValues: { ':r': rev } } : { ConditionExpression: 'attribute_not_exists(pk)' }),
      }));
      return true;
    } catch (e) {
      if (e instanceof ConditionalCheckFailedException) return false;
      throw e;
    }
  },
  delete: async (pk, sk) => void (await db.send(new DeleteCommand({ TableName, Key: { pk, sk } }))),
  async hasFile(Key) {
    try { await s3.send(new HeadObjectCommand({ Bucket, Key })); return true; }
    catch (e) { if ((e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404 || (e as Error).name === 'NotFound') return false; throw e; }
  },
  uploadUrl: (Key, ContentLength, ContentType) => getSignedUrl(s3, new PutObjectCommand({ Bucket, Key, ContentLength, ContentType }), { expiresIn: 600, signableHeaders: new Set(['content-length', 'content-type']) }),
  downloadUrl: (Key) => getSignedUrl(s3, new GetObjectCommand({ Bucket, Key }), { expiresIn: 600 }),
  putText: async (Key, Body) => void (await s3.send(new PutObjectCommand({ Bucket, Key, Body, ContentType: 'application/json' }))),
  getText: async (Key) => (await s3.send(new GetObjectCommand({ Bucket, Key }))).Body!.transformToString(),
};

const handle = createApi(store, process.env.DEFAULT_PLAN === 'paid' ? 'paid' : 'free');

export async function handler(event: any) {
  // The browser's preflight carries no token. API Gateway adds the CORS headers; it only needs a success status.
  if (event.requestContext.http.method === 'OPTIONS') return { statusCode: 204 };
  const res = await handle({
    method: event.requestContext.http.method,
    path: event.rawPath,
    userId: event.requestContext.authorizer?.jwt?.claims?.sub ?? '',
    body: event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString() : event.body,
  });
  return { statusCode: res.status, headers: { 'content-type': 'application/json' }, body: JSON.stringify(res.body) };
}
