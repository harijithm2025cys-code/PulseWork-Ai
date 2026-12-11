import { expect, test, beforeAll as before, afterAll as after, jest } from "@jest/globals";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import User from "../model/User.js";
import File from "../model/File.js";
import Team from "../model/Team.js";
import RevokedToken from "../model/RevokedToken.js";
import AIDailyUsage from "../model/AIDailyUsage.js";
import AIUsageLog from "../model/AIUsageLog.js";
import cloudinary from "../config/cloudinaryConfig.js";
import { JWT_AUDIENCE, JWT_ISSUER } from "../config/jwtConfig.js";
import { splitIntoChunks } from "../services/textChunkService.js";
import { extractPDFText } from "../services/pdfExtractor.js";
import { generateEmbedding, generateEmbeddings } from "../services/embeddingService.js";
import { generateDocumentAnswer } from "../services/geminiService.js";
import { storeChunks, queryChunks, deleteDocumentVectors } from "../services/pineconeService.js";

process.env.JWT_SECRET = "test_secret_test_secret_test_secret_123";
process.env.CORS_ORIGINS = "http://localhost:5173";
process.env.PINECONE_API_KEY = "test-pinecone-key";
process.env.PINECONE_INDEX_NAME = "pulseworks-vectors-2048";
process.env.GEMINI_API_KEY = "test-gemini-key";
process.env.CLOUDINARY_CLOUD_NAME = "demo";
process.env.CLOUDINARY_API_KEY = "key";
process.env.CLOUDINARY_API_SECRET = "secret";

const userAId = "64b000000000000000000001";
const userBId = "64b000000000000000000002";
const teamAId = "64b0000000000000000000a1";

const signToken = (sub) => jwt.sign({ sub, role: "user" }, process.env.JWT_SECRET, {
  issuer: JWT_ISSUER,
  audience: JWT_AUDIENCE,
  expiresIn: "1h",
});

// Valid minimal PDF containing extractable text "PulseWork revenue target is 420000."
const samplePdfBuffer = Buffer.from(
  "%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n"
  + "2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n"
  + "3 0 obj<</Type/Page/MediaBox[0 0 300 144]/Parent 2 0 R/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n"
  + "4 0 obj<</Length 58>>stream\nBT /F1 18 Tf 10 80 Td (PulseWork revenue target is 420000.) Tj ET\nendstream endobj\n"
  + "5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n"
  + "xref\n0 6\n0000000000 65535 f \n0000000009 00000 n \n0000000056 00000 n \n0000000113 00000 n \n0000000237 00000 n \n0000000345 00000 n \n"
  + "trailer<</Size 6/Root 1 0 R>>\nstartxref\n415\n%%EOF"
);

test("splitIntoChunks creates overlapping chunks and skips blank strings", () => {
  assert.deepEqual(splitIntoChunks("   "), []);
  const text = "A".repeat(120) + " " + "B".repeat(120);
  const chunks = splitIntoChunks(text, 150, 30);
  assert.equal(chunks.length, 2);
  assert.ok(chunks[0].length <= 150);
  assert.ok(chunks[1].length <= 150);
});

test("pineconeService stores, filters strictly by tenantId, and deletes vectors", async () => {
  const stored = [];
  let deletedIds = [];
  const mockIndex = {
    async upsert({ records }) {
      stored.push(...records);
    },
    async query({ filter, includeMetadata }) {
      assert.equal(includeMetadata, true);
      const allowedTenants = filter.tenantId?.$eq ? [filter.tenantId.$eq] : (filter.tenantId?.$in || []);
      return {
        matches: stored
          .filter((rec) => allowedTenants.includes(rec.metadata.tenantId))
          .filter((rec) => !filter.attachmentId || rec.metadata.attachmentId === filter.attachmentId.$eq)
          .map((rec) => ({ id: rec.id, score: 0.92, metadata: rec.metadata })),
      };
    },
    async deleteMany({ ids }) {
      deletedIds.push(...ids);
    },
  };

  await storeChunks({
    chunks: ["Secret doc A content"],
    embeddings: [new Array(2048).fill(0.1)],
    attachmentId: "docA",
    tenantId: "tenant-A",
    filename: "secret-a.pdf",
    index: mockIndex,
  });

  const tenantAMatches = await queryChunks({ vector: [0.1], tenantIds: ["tenant-A"], index: mockIndex });
  assert.equal(tenantAMatches.length, 1);
  assert.equal(tenantAMatches[0].metadata.filename, "secret-a.pdf");

  const tenantBMatches = await queryChunks({ vector: [0.1], tenantIds: ["tenant-B"], index: mockIndex });
  assert.equal(tenantBMatches.length, 0);

  await assert.rejects(() => queryChunks({ vector: [0.1], tenantIds: [], index: mockIndex }), /Authorized tenant scope/);

  await deleteDocumentVectors({ attachmentId: "docA", chunkCount: 1, index: mockIndex });
  assert.deepEqual(deletedIds, ["docA-chunk-0"]);
});

const { default: app } = await import("../app.js");

let server;
let base;
const storedFiles = new Map();
const originalUserFindById = User.findById;
const originalRevokedExists = RevokedToken.exists;
const originalTeamFind = Team.find;
const originalTeamFindById = Team.findById;
const originalFileCreate = File.create;
const originalFileFind = File.find;
const originalFileFindById = File.findById;
const originalFileFindOne = File.findOne;
const originalFileDeleteOne = File.deleteOne;
const originalDailyUsage = AIDailyUsage.findOneAndUpdate;
const originalUsageLogCreate = AIUsageLog.create;
const originalUploadStream = cloudinary.uploader.upload_stream;
const originalDestroy = cloudinary.uploader.destroy;
const originalFetch = globalThis.fetch;

before(async () => {
  RevokedToken.exists = async () => null;
  User.findById = (id) => ({
    select: async () => ({
      id: String(id),
      _id: String(id),
      role: "user",
      isActive: true,
    }),
  });
  Team.find = () => ({
    select: async () => [],
  });
  Team.findById = () => ({
    select: async () => ({
      _id: teamAId,
      createdBy: userAId,
      members: [userAId],
      memberRoles: [{ userId: userAId, role: "owner" }],
    }),
  });
  AIDailyUsage.findOneAndUpdate = async () => ({ _id: "u-day", count: 1 });
  AIUsageLog.create = async () => ({});
  cloudinary.uploader.upload_stream = (_opts, cb) => ({
    end(buf) {
      cb(null, {
        public_id: `pulsework/files/${Date.now()}`,
        resource_type: "raw",
        secure_url: "https://res.cloudinary.com/demo/raw/upload/v1/doc.pdf",
        bytes: buf.length,
      });
    },
  });
  cloudinary.uploader.destroy = async () => ({ result: "ok" });

  File.create = async (doc) => {
    const _id = new mongoose.Types.ObjectId();
    const record = {
      ...doc,
      _id,
      id: String(_id),
      toJSON() {
        return {
          id: String(_id),
          originalName: doc.originalName,
          mimetype: doc.mimetype,
          size: doc.size,
          uploadedBy: String(doc.uploadedBy),
          tenantId: doc.tenantId,
          chunkCount: doc.chunkCount,
          vectorDimension: doc.vectorDimension,
        };
      },
    };
    storedFiles.set(String(_id), record);
    return record;
  };
  File.find = (filter) => ({
    sort: async () => {
      const allowed = filter.tenantId?.$in || [filter.tenantId];
      return [...storedFiles.values()].filter((file) => allowed.includes(file.tenantId));
    },
  });
  File.findById = (id) => ({
    select: async () => storedFiles.get(String(id)) || null,
  });
  File.findOne = async (filter) => {
    const record = storedFiles.get(String(filter._id));
    if (!record) return null;
    const allowed = filter.tenantId?.$in || [filter.tenantId];
    return allowed.includes(record.tenantId) ? record : null;
  };
  File.deleteOne = async (filter) => {
    storedFiles.delete(String(filter._id));
    return { deletedCount: 1 };
  };

  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.includes(":embedContent")) {
      return new Response(JSON.stringify({ embedding: { values: new Array(2048).fill(0.25) } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (target.includes(":generateContent")) {
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: "The PulseWork revenue target is 420000." }] } }],
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return originalFetch(url, options);
  };

  await new Promise((resolve) => (server = app.listen(0, "127.0.0.1", resolve)));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  User.findById = originalUserFindById;
  RevokedToken.exists = originalRevokedExists;
  Team.find = originalTeamFind;
  Team.findById = originalTeamFindById;
  File.create = originalFileCreate;
  File.find = originalFileFind;
  File.findById = originalFileFindById;
  File.findOne = originalFileFindOne;
  File.deleteOne = originalFileDeleteOne;
  AIDailyUsage.findOneAndUpdate = originalDailyUsage;
  AIUsageLog.create = originalUsageLogCreate;
  cloudinary.uploader.upload_stream = originalUploadStream;
  cloudinary.uploader.destroy = originalDestroy;
  globalThis.fetch = originalFetch;
  await new Promise((resolve) => server.close(resolve));
});

test("API enforces tenant isolation across /api/files and /api/document-qa/ask", async () => {
  storedFiles.clear();
  const docId = new mongoose.Types.ObjectId();
  storedFiles.set(String(docId), {
    _id: docId,
    id: String(docId),
    originalName: "q4-targets.pdf",
    filename: "pulsework/files/q4-targets",
    publicId: "pulsework/files/q4-targets",
    resourceType: "raw",
    mimetype: "application/pdf",
    size: 512,
    uploadedBy: userAId,
    tenantId: `user:${userAId}`,
    chunkCount: 1,
    vectorDimension: 2048,
    toJSON() {
      return { id: String(docId), originalName: "q4-targets.pdf", tenantId: `user:${userAId}`, chunkCount: 1 };
    },
  });

  // PDF text extraction + embedding + RAG generation pipeline
  const extracted = await extractPDFText(samplePdfBuffer);
  assert.match(extracted, /420000/);
  const vectors = await generateEmbeddings(splitIntoChunks(extracted));
  assert.equal(vectors.length, 1);
  assert.equal(vectors[0].length, 2048);
  const queryVec = await generateEmbedding("What is the revenue target?");
  assert.equal(queryVec.length, 2048);
  const ragAnswer = await generateDocumentAnswer("What is the revenue target?", extracted);
  assert.match(ragAnswer, /420000/);

  // User A lists their file
  const listA = await fetch(`${base}/api/files`, {
    headers: { Authorization: `Bearer ${signToken(userAId)}` },
  });
  assert.equal(listA.status, 200);
  const listABody = await listA.json();
  assert.equal(listABody.files.length, 1);

  // User B cannot see User A's file
  const listB = await fetch(`${base}/api/files`, {
    headers: { Authorization: `Bearer ${signToken(userBId)}` },
  });
  assert.equal(listB.status, 200);
  assert.equal((await listB.json()).files.length, 0);

  // User B gets 403 when asking Q&A about User A's attachmentId
  const askB = await fetch(`${base}/api/document-qa/ask`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${signToken(userBId)}`,
    },
    body: JSON.stringify({ question: "What is the revenue target?", attachmentId: String(docId) }),
  });
  assert.equal(askB.status, 403);

  // User B gets 404 when attempting to delete User A's file
  const delB = await fetch(`${base}/api/files/${docId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${signToken(userBId)}` },
  });
  assert.equal(delB.status, 404);

  // User B gets 403 trying to upload into Team A when not a member
  const form = new FormData();
  form.append("file", new Blob([samplePdfBuffer], { type: "application/pdf" }), "contract.pdf");
  form.append("teamId", teamAId);
  const forbiddenUpload = await fetch(`${base}/api/files/upload`, {
    method: "POST",
    headers: { Authorization: `Bearer ${signToken(userBId)}` },
    body: form,
  });
  assert.equal(forbiddenUpload.status, 403);

  // User A deletes their own file cleanly
  const delA = await fetch(`${base}/api/files/${docId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${signToken(userAId)}` },
  });
  assert.equal(delA.status, 200);
});
