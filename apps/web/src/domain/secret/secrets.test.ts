import { describe, expect, it } from "vitest";
import { tagTree } from "../tag/tags";
import {
  activeSecretTags,
  hashPin,
  hasSecretTag,
  isPin,
  NO_SECRETS,
  parseSecrets,
  pinMatches,
  secretTagName,
  touchSecrets,
  withoutSecrets,
} from "./secrets";

describe("parseSecrets", () => {
  it("falls back to none for anything unreadable", () => {
    expect(parseSecrets(undefined)).toEqual(NO_SECRETS);
    expect(parseSecrets("x")).toEqual(NO_SECRETS);
    expect(
      parseSecrets({ tags: "secret", hidden: "yes", pin: { salt: 1 }, updated: "yesterday" }),
    ).toEqual(NO_SECRETS);
  });

  it("keeps single tags, lowercase, each once", () => {
    const secrets = parseSecrets({
      tags: ["#Secret", "secret", "a#b", "bank", 3, ""],
      hidden: true,
      pin: { salt: "0a", hash: "ff" },
      updated: "2026-12-14T10:00:00.000Z",
    });
    expect(secrets).toEqual({
      tags: ["secret", "bank"],
      hidden: true,
      pin: { salt: "0a", hash: "ff" },
      updated: "2026-12-14T10:00:00.000Z",
    });
  });
});

describe("touchSecrets", () => {
  it("stamps the time of the change", () => {
    expect(touchSecrets(NO_SECRETS, new Date("2026-12-14T10:00:00Z")).updated).toBe(
      "2026-12-14T10:00:00.000Z",
    );
  });
});

describe("secretTagName", () => {
  it("reads one tag, with or without #", () => {
    expect(secretTagName("#Top_Secret")).toBe("top_secret");
    expect(secretTagName(" bank ")).toBe("bank");
  });

  it("refuses chains and other text", () => {
    expect(secretTagName("a#b")).toBeNull();
    expect(secretTagName("two words")).toBeNull();
    expect(secretTagName("#")).toBeNull();
  });
});

describe("hasSecretTag", () => {
  it("matches a tag by name, any case", () => {
    const tags = activeSecretTags({
      ...NO_SECRETS,
      tags: ["secret"],
      pin: { salt: "", hash: "" },
    });
    expect(hasSecretTag(["Work", "Secret"], tags)).toBe(true);
    expect(hasSecretTag(["work"], tags)).toBe(false);
  });

  it("does nothing until a PIN is set", () => {
    const tags = activeSecretTags({ ...NO_SECRETS, tags: ["secret"] });
    expect(hasSecretTag(["secret"], tags)).toBe(false);
  });
});

describe("withoutSecrets", () => {
  // n1: #work#secret, n2: #work, n3: #secret#bank, n4: #work #secret
  const tree = tagTree([
    {
      tag: { name: "work" },
      chains: [
        { noteId: "n1", tags: ["work"] },
        { noteId: "n2", tags: ["work"] },
        { noteId: "n4", tags: ["work"] },
      ],
    },
    {
      tag: { name: "secret" },
      parents: ["work"],
      chains: [
        { noteId: "n1", tags: ["work", "secret"] },
        { noteId: "n3", tags: ["secret"] },
        { noteId: "n4", tags: ["secret"] },
      ],
    },
    {
      tag: { name: "bank" },
      parents: ["secret"],
      chains: [{ noteId: "n3", tags: ["secret", "bank"] }],
    },
  ]);

  it("drops the secret folders, the secret notes and folders left empty", () => {
    const shown = withoutSecrets(tree, new Set(["secret"]), new Set(["n1", "n3", "n4"]));
    expect(shown).toEqual([
      { tag: { name: "work" }, label: "work", count: 1, noteIds: ["n2"], children: [] },
    ]);
  });

  it("keeps the tree as it is without secret tags", () => {
    expect(withoutSecrets(tree, new Set(), new Set(["n1"]))).toEqual(tree);
  });
});

describe("PIN", () => {
  it("is four digits", () => {
    expect(isPin("0123")).toBe(true);
    expect(isPin("123")).toBe(false);
    expect(isPin("12a4")).toBe(false);
    expect(isPin("12345")).toBe(false);
  });

  it("is kept salted and checked against its hash", async () => {
    const saved = await hashPin("4321");
    expect(saved.hash).not.toContain("4321");
    expect(await pinMatches("4321", saved)).toBe(true);
    expect(await pinMatches("1234", saved)).toBe(false);
    expect((await hashPin("4321")).hash).not.toBe(saved.hash);
  });
});
