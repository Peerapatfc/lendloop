// Tells Convex to trust JWTs issued by Clerk. CLERK_JWT_ISSUER_DOMAIN is a
// Convex deployment env var (set with `npx convex env set`), not a secret.
const authConfig = {
  providers: [
    {
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN,
      applicationID: "convex",
    },
  ],
};

export default authConfig;
