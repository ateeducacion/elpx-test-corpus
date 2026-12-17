interface Reference {
    start: number;
    end: number;
    path: string;
}
export declare function scanResourceReferences(text: string, isJson?: boolean): Reference[];
export declare function replaceResourceReferences(text: string, isJson?: boolean): string;
export {};
