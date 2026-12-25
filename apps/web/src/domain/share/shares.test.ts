import {
  inShare,
  NO_SHARES,
  parsePeople,
  parseSharedNote,
  parseShareIndex,
  personName,
  planPublishing,
  withCopy,
  type OwnShare,
} from "./shares";

const ID = "22222222-2222-4222-8222-222222222222";
const none: ReadonlySet<string> = new Set();

function own(item: { noteId?: string; tag?: string }, copies: Record<string, number> = {}) {
  return {
    id: "s1",
    noteId: item.noteId ?? null,
    tag: item.tag ?? null,
    title: "",
    people: [],
    copies: Object.entries(copies).map(([noteId, revision]) => ({ noteId, revision })),
  } satisfies OwnShare;
}

describe("parsePeople", () => {
  it("takes emails and account ids separated by commas, each once", () => {
    expect(parsePeople(`Bob@Example.com, ${ID.toUpperCase()},bob@example.com ,`)).toEqual({
      people: ["bob@example.com", ID],
      bad: [],
    });
    expect(parsePeople("a@b.co; c@d.co\ne@f.co").people).toHaveLength(3);
  });

  it("names what is neither, as typed", () => {
    expect(parsePeople("Bob, a@b, x@y.co, 1234")).toEqual({
      people: ["x@y.co"],
      bad: ["Bob", "a@b", "1234"],
    });
    expect(parsePeople("  ")).toEqual({ people: [], bad: [] });
  });
});

describe("inShare", () => {
  it("covers the notes with the tag, but no secret one", () => {
    const share = own({ tag: "java" });
    const secret = new Set(["diary"]);
    expect(inShare(share, { id: "a", tags: ["java"] }, secret)).toBe(true);
    expect(inShare(share, { id: "a", tags: ["go"] }, secret)).toBe(false);
    expect(inShare(share, { id: "a", tags: ["java", "diary"] }, secret)).toBe(false);
    expect(inShare(share, { id: "a", tags: ["java"] }, new Set(["java"]))).toBe(false);
  });

  it("covers a secret note shared on its own", () => {
    expect(inShare(own({ noteId: "a" }), { id: "a", tags: ["diary"] }, new Set(["diary"]))).toBe(
      true,
    );
    expect(inShare(own({ noteId: "a" }), { id: "b", tags: [] }, none)).toBe(false);
  });
});

describe("planPublishing", () => {
  const note = (id: string, revision: number, ...tags: string[]) => ({ id, revision, tags });

  it("uploads what is missing or behind and withdraws what left the share", () => {
    const share = own({ tag: "java" }, { behind: 1, same: 4, left: 2, newer: 9, absent: 3 });
    const plan = planPublishing(
      [share],
      [
        note("new", 1, "java"),
        note("behind", 2, "java"),
        note("same", 4, "java"),
        note("left", 3, "go"),
        note("newer", 8, "go"), // Another device published a later revision.
        note("other", 1, "go"),
      ],
      none,
    );
    expect(plan).toEqual({
      upload: [
        { shareId: "s1", noteId: "new", revision: 1 },
        { shareId: "s1", noteId: "behind", revision: 2 },
      ],
      withdraw: [{ shareId: "s1", noteId: "left", revision: 3 }],
    });
  });

  it("withdraws a note whose tag became secret, though its text is the same", () => {
    const plan = planPublishing(
      [own({ tag: "java" }, { a: 1 })],
      [note("a", 1, "java", "diary")],
      new Set(["diary"]),
    );
    expect(plan.withdraw).toEqual([{ shareId: "s1", noteId: "a", revision: 1 }]);
  });

  it("has nothing left to do once its changes are in the index", () => {
    const index = { ...NO_SHARES, mine: [own({ tag: "java" }, { b: 1 })] };
    const notes = [note("a", 2, "java"), note("b", 1)];
    const { upload, withdraw } = planPublishing(index.mine, notes, none);
    let after = index as typeof NO_SHARES;
    for (const change of upload) after = withCopy(after, change, true);
    for (const change of withdraw) after = withCopy(after, change, false);
    expect(planPublishing(after.mine, notes, none)).toEqual({ upload: [], withdraw: [] });
  });
});

describe("validation", () => {
  it("reads back an index and refuses anything else", () => {
    const index = {
      revision: 3,
      mine: [own({ noteId: "a" }, { a: 1 })],
      received: [
        {
          ...own({ tag: "go" }),
          people: undefined,
          accepted: false,
          owner: { id: ID, email: "ada@example.com", name: "Ada" },
        },
      ],
    };
    expect(parseShareIndex(index).received[0]?.owner.name).toBe("Ada");
    for (const bad of [null, {}, { ...index, revision: -1 }, { ...index, mine: [{ id: "x" }] }]) {
      expect(() => parseShareIndex(bad)).toThrow();
    }
    expect(() => parseShareIndex({ ...index, mine: [own({ noteId: "a", tag: "b" })] })).toThrow();
  });

  it("drops a stored note that is not one", () => {
    const note = { shareId: "s1", noteId: "a", markdown: "x", revision: 1 };
    expect(parseSharedNote(note)).toEqual(note);
    expect(parseSharedNote({ ...note, markdown: 1 })).toBeNull();
    expect(parseSharedNote(undefined)).toBeNull();
  });
});

it("calls a person by name, else by what is known of them", () => {
  expect(personName({ name: "Ada", email: "ada@example.com" })).toBe("Ada");
  expect(personName({ name: " ", email: "ada@example.com" })).toBe("ada@example.com");
  expect(personName({ name: "", email: null, userId: ID })).toBe(ID);
});
