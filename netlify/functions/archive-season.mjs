import maintenance from "../../server/seasonArchive.js";

export default async () => {
  // Scheduled functions run outside Lambda compatibility mode.
  process.env.NETLIFY = "true";
  const result = await maintenance.runSeasonMaintenance();
  console.log("Season maintenance:", JSON.stringify(result));
};

export const config = { schedule: "@daily" };
