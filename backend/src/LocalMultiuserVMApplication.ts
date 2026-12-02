import api from "./Api";
import { startServer } from "./Server";
import MemoryPersister from "./database/MemoryPersister";
import PlaintextMultiuserAuthenticationProvider from "./authentication/PlaintextMultiuserAuthenticationProvider";
import LocalMultiuserVMProvider from "./providers/LocalMultiuserVMProvider";

console.log(
  "Attempting to start Local Multiuser VM Application using static user to host mapping.",
);
const persister = new MemoryPersister();

const authProviders = [new PlaintextMultiuserAuthenticationProvider(persister)];
const apiRouter = api(
  persister,
  authProviders,
  new LocalMultiuserVMProvider(),
);

startServer(apiRouter, authProviders);
