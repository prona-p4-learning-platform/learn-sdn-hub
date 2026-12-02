import api from "./Api";
import { startServer } from "./Server"; 
import MongoDBPersister from "./database/MongoDBPersister";
import MongoDBAuthenticationProvider from "./authentication/MongoDBAuthenticationProvider";
import ProxmoxProvider from "./providers/ProxmoxProvider";

const MONGODB_URL = process.env.MONGODB_URL;

if (MONGODB_URL) {
  const persister = new MongoDBPersister(MONGODB_URL);

  console.log("Attempting to start Proxmox Application.");

  const authProviders = [new MongoDBAuthenticationProvider(persister)];
  const apiRouter = api(
    persister,
    authProviders,
    new ProxmoxProvider(),
  );

  startServer(apiRouter, authProviders);

} else {
  console.log("MongoDB URL not set. Aborting...");
  process.exit(1);
}