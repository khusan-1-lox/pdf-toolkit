import createMiddleware from "next-intl/middleware";
import { routing } from "./routing";

export default createMiddleware(routing);

export const config = {
  matcher: ["/", "/(ru|en|uz)/:path*", "/((?!api|_next|_vercel|.*\\..*).*)"],
};
