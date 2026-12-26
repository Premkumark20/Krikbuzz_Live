import { describe, expect, it } from "vitest";
import { SignJWT } from "jose";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { signAuthToken, verifyAuthToken } from "@/lib/auth/jwt";
import { getServerEnv } from "@/config/env";

describe("Authentication & Token Security", () => {
  it("hashes and verifies passwords using bcrypt", async () => {
    const hash = await hashPassword("SuperSecret123!");
    expect(hash).not.toBe("SuperSecret123!");
    expect(await verifyPassword("SuperSecret123!", hash)).toBe(true);
    expect(await verifyPassword("WrongPassword", hash)).toBe(false);
  });

  it("signs, verifies, and rejects tampered or expired JWTs", async () => {
    const token = await signAuthToken({
      id: "user-1",
      name: "Fan One",
      email: "fan1@example.com",
      role: "fan",
    });

    const verified = await verifyAuthToken(token);
    expect(verified).toEqual({
      id: "user-1",
      name: "Fan One",
      email: "fan1@example.com",
      role: "fan",
    });

    expect(await verifyAuthToken(`${token}tampered`)).toBeNull();

    const secret = new TextEncoder().encode(getServerEnv().jwtSecret);
    const expiredToken = await new SignJWT({
      sub: "user-1",
      email: "fan1@example.com",
      name: "Fan One",
      role: "fan",
    })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(secret);

    expect(await verifyAuthToken(expiredToken)).toBeNull();
  });
});
