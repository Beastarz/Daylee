import { tagColour } from "./dates";

export const Tag = ({ name }: { name: string }) => <span className={`tag tag-${tagColour(name)}`}>{name}</span>;
