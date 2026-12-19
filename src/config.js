"use strict";
// One place for every tunable. Environment variables override the defaults.
const env = process.env;
module.exports = {
  // GPT-6.1 Terra through the US cross-region inference profile in Bedrock.
  modelId: env.CU_MODEL_ID || "us.openai.gpt-6.1-terra",
  // The AWS SDK reads credentials itself (AWS_PROFILE, SSO, env keys, ~/.aws).
  region: env.CU_AWS_REGION || env.AWS_REGION || env.AWS_DEFAULT_REGION || "us-west-2",
  // Pointer drift (a resting hand on the trackpad) is not a takeover by default.
  // Keyboard activity and held mouse buttons always are. CU_STRICT_POINTER=1
  // also pauses when the pointer moves more than 6 points on its own.
  strictPointer: env.CU_STRICT_POINTER === "1",
  timing: env.CU_TIMING === "1", // print per-turn model/action time
  maxTurns: 20, // model round trips per request
  maxSteps: 8, // actions per tool call
  maxTokens: 2000,
  requestTimeoutMs: 90_000,
  shotWidth: 1280, // longest screenshot side sent to the model
  // auto (default): never ask. Every step is still validated and checked.
  // all: ask for every click, text and unsafe key.
  // matters: ask when something is paid, sent, deleted, run or agreed to.
  // never: ask only for the mandatory kinds (pay, delete, run, agree).
  askMode: env.CU_ASK || "auto",
};
