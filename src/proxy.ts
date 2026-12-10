import { clerkMiddleware } from "@clerk/nextjs/server";

// Attaches Clerk auth state to requests. It does not block any route by
// itself: authorization is enforced inside Convex functions, not here.
export default clerkMiddleware();

export const config = {
  matcher: [
    // Skip Next.js internals and static files
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
