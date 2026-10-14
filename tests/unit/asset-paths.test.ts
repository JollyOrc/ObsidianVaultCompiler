import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { encodeAssetPath } from "../../plugin/src/utils.ts";

describe("asset path encoding", () => {
  it("encodes spaces as %20", () => {
    assert.equal(encodeAssetPath("assets/file name.png"), "assets/file%20name.png");
  });

  it("preserves path separators", () => {
    assert.equal(encodeAssetPath("assets/sub/file name.png"), "assets/sub/file%20name.png");
  });
});
