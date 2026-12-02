import dotenv from "dotenv";
import Locations from "../components/places/data/Locations";
import { saveLocations } from "../components/places/data/SaveLocations";
import { getSupabase } from "../lib/backend-supabase";

dotenv.config({ path: ".env.local" });

saveLocations(getSupabase(), Locations)
  .then(({ data, error }) => {
    if (error) throw error;
    console.log(data);
  })
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
