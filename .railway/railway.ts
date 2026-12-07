import { defineRailway, github, project, service } from "railway/iac";

// This partial manages the backend only; database resources and variables stay unmanaged.
export const partial = "DukaPilot";

export default defineRailway(() => {
  const backend = service("DukaPilot", {
    source: github("kadioko/DukaPilot", { branch: "main", checkSuites: false, rootDirectory: "backend" }),
    build: { buildCommand: "npm install && npm run db:deploy", builder: "NIXPACKS", dockerfilePath: "/backend/Dockerfile", watchPatterns: ["/backend/**"] },
    deploy: { restartPolicyType: "ON_FAILURE", restartPolicyMaxRetries: 5 },
    start: "node scripts/migrate-and-start.js",
    healthcheck: "/health",
    healthcheckTimeout: 30,
    replicas: { "europe-west4-drams3a": 1 },
    networking: { privateNetworkEndpoint: "dukapilot" },
  });

  return project("dukapilot", {
    variables: { managed: false },
    resources: [backend],
  });
});
