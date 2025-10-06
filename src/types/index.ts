export interface ParsedMRZData {
  documentType: string;
  countryCode: string;
  nationality: string;
  documentNumber: string;
  surname: string;
  givenName: string;
  dateOfBirth: string;
  sex: string;
  placeOfBirth?: string;
  placeOfIssue?: string;
  dateOfIssue?: string;
  expirationDate: string;
  rawMRZ: string;
  isValid?: boolean;
}

export interface TextRecognitionResult {
  resultText: string;
  blocks?: TextBlock[];
}

export interface TextBlock {
  text: string;
  frame: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  lines?: TextLine[];
}

export interface TextLine {
  text: string;
  frame: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  elements?: TextElement[];
}

export interface TextElement {
  text: string;
  frame: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}
