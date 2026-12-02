import helmet from "helmet";

// Adds safe security headers to every response
export default helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" }, // lets the frontend show uploaded images
});
