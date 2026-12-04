import { describe, expect, it, vi } from "vitest";
import { getMe } from "../../src/services/me-service.js";

const profile = {
  id: "u1",
  name: "Ana",
  email: "ana@ufpe.br",
  image: null,
  isAdmin: false,
  managedCoordinationIds: ["c1"],
};

describe("getMe", () => {
  it("returns the profile of the actor, looked up by the actor id only", async () => {
    const findProfile = vi.fn(async () => profile);
    await expect(getMe({ findProfile }, { userId: "u1", isAdmin: true })).resolves.toEqual(profile);
    expect(findProfile).toHaveBeenCalledWith("u1");
  });

  it("answers UNAUTHENTICATED (401) when the user no longer exists", async () => {
    const error = await getMe({ findProfile: async () => null }, { userId: "gone", isAdmin: false }).catch(
      (e: unknown) => e,
    );
    expect(error).toMatchObject({ code: "UNAUTHENTICATED", statusCode: 401 });
  });
});
