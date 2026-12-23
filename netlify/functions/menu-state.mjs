import { getStore } from "@netlify/blobs";
import {mitZugang} from '../lib/zugang.mjs';

const DEFAULT_STATE = {
  prepTime: "ca. 35 Minuten",
  statusMode: "auto",
  soldOut: []
};

export default mitZugang(async (req) => {
  // Disable this legacy admin endpoint only on the dedicated NEBU test site.
  if(Netlify.env.get('SITE_ID')==='ed3132b0-8acf-40ef-a45d-79c12597e622')return new Response('Not Found',{status:404});

  const store = getStore("nebu-sushi-state");

  if(req.method === "GET"){

    const data = await store.get("state", { type: "json" });

    return Response.json(data || DEFAULT_STATE);

  }

  if(req.method === "POST"){

    let body;

    try{
      body = await req.json();
    }catch(error){
      return Response.json({ error: "Ungültige Anfrage" }, { status: 400 });
    }

    const correctPassword = process.env.ADMIN_PASSWORD;

    if(!correctPassword || body.password !== correctPassword){

      return Response.json({ error: "Falsches Passwort" }, { status: 401 });

    }

    if(body.action === "verify"){

      return Response.json({ success: true });

    }

    const validStatusModes = ["auto", "open", "closed"];

    const newState = {
      prepTime: typeof body.prepTime === "string" && body.prepTime.trim()
        ? body.prepTime.trim()
        : DEFAULT_STATE.prepTime,
      statusMode: validStatusModes.includes(body.statusMode)
        ? body.statusMode
        : DEFAULT_STATE.statusMode,
      soldOut: Array.isArray(body.soldOut) ? body.soldOut : []
    };

    await store.set("state", JSON.stringify(newState));

    return Response.json({ success: true, state: newState });

  }

  return new Response("Method Not Allowed", { status: 405 });

});

export const config = {
  path: "/api/menu-state"
};
