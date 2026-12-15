"use client";
import dynamic from "next/dynamic";

export const CardPurchase = dynamic(() =>
  import("./set-purchase").then((module) => module.SetPurchase),
);
