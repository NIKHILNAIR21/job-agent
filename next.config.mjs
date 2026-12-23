/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["exceljs"],
  outputFileTracingIncludes: {
    "/api/jobs": ["./data/jobs.xlsx"],
  },
};
export default nextConfig;
