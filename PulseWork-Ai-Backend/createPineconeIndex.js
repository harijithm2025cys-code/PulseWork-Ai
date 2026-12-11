import { loadEnv } from "./config/loadEnv.js";
import { getPineconeClient, getPineconeIndexName } from "./config/pinecone.js";

loadEnv();

const indexName = getPineconeIndexName();
const configuredDim = Number.parseInt(process.env.PINECONE_DIMENSION || "2048", 10);
const dimension = Number.isInteger(configuredDim) && configuredDim > 0 ? configuredDim : 2048;

try {
  const pc = getPineconeClient();
  const { indexes = [] } = await pc.indexes.list();
  if (indexes.some((index) => index.name === indexName)) {
    console.log(`Pinecone index "${indexName}" already exists.`);
  } else {
    await pc.indexes.create({
      name: indexName,
      schema: {
        fields: {
          _values: {
            type: "dense_vector",
            dimension,
            metric: "cosine",
          },
        },
      },
      deployment: {
        deploymentType: "managed",
        cloud: "aws",
        region: "us-east-1",
      },
      waitUntilReady: true,
    });
    console.log(`Vector index "${indexName}" (dimension ${dimension}) created successfully!`);
  }
} catch (error) {
  console.error("Pinecone index creation failed:", error?.message || error);
  process.exitCode = 1;
}
