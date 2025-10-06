import { ParsedMRZData } from '../types';

export class MRZParser {
  static validateCheckDigit(data: string, checkDigit: string): boolean {
    const weights = [7, 3, 1];
    let sum = 0;
    
    for (let i = 0; i < data.length; i++) {
      const char = data[i];
      let value: number;
      
      if (char >= '0' && char <= '9') {
        value = parseInt(char, 10);
      } else if (char >= 'A' && char <= 'Z') {
        value = char.charCodeAt(0) - 'A'.charCodeAt(0) + 10;
      } else {
        value = 0; // '<' character
      }
      
      sum += value * weights[i % 3];
    }
    
    return (sum % 10).toString() === checkDigit;
  }

  static parsePassportMRZ(mrzLines: string[]): ParsedMRZData | null {
    if (mrzLines.length < 2) return null;
    
    try {
      const line1 = mrzLines[0];
      const line2 = mrzLines[1];
      
      // Parse Line 1: P<COUNTRYCODE<SURNAME<<GIVENNAME<<<<<<<<<<<<<<<<
      const documentType = line1.charAt(0); // P for passport
      const countryCode = line1.substring(2, 5);
      
      // Extract names from line 1
      const namesPart = line1.substring(5);
      const nameParts = namesPart.split('<<');
      const surname = nameParts[0]?.replace(/</g, ' ').trim() || '';
      const givenName = nameParts[1]?.replace(/</g, ' ').trim() || '';
      
      // Parse Line 2: PASSPORTNUMBER<COUNTRYCODE<BIRTHDATE<SEX<EXPIRYDATE<PERSONALNUM<<<<<<<<<<<<<<<CHECKDIGIT
      const documentNumber = line2.substring(0, 9).replace(/</g, '');
      const documentNumberCheck = line2.charAt(9);
      const nationality = line2.substring(10, 13);
      const dateOfBirth = line2.substring(13, 19);
      const dateOfBirthCheck = line2.charAt(19);
      const sex = line2.charAt(20);
      const expirationDate = line2.substring(21, 27);
      const expirationDateCheck = line2.charAt(27);
      
      // Validate check digits
      const isDocumentNumberValid = this.validateCheckDigit(
        line2.substring(0, 9), documentNumberCheck
      );
      const isDateOfBirthValid = this.validateCheckDigit(
        dateOfBirth, dateOfBirthCheck
      );
      const isExpirationDateValid = this.validateCheckDigit(
        expirationDate, expirationDateCheck
      );

      return {
        documentType,
        countryCode,
        nationality,
        documentNumber,
        surname,
        givenName,
        dateOfBirth,
        sex: sex === 'M' ? 'Male' : sex === 'F' ? 'Female' : sex,
        expirationDate,
        rawMRZ: mrzLines.join('\n'),
        isValid: isDocumentNumberValid && isDateOfBirthValid && isExpirationDateValid
      };
    } catch (error) {
      console.error('MRZ parsing error:', error);
      return null;
    }
  }

  static formatDate(dateStr: string): string {
    if (dateStr.length === 6) {
      const year = parseInt(dateStr.substring(0, 2), 10);
      const month = dateStr.substring(2, 4);
      const day = dateStr.substring(4, 6);
      
      // Assume dates in the future (next 20 years) are from 1900s
      const fullYear = year < 30 ? 2000 + year : 1900 + year;
      
      return `${day}/${month}/${fullYear}`;
    }
    return dateStr;
  }

  static extractAdditionalData(ocrText: string, mrzData: ParsedMRZData): ParsedMRZData {
    // Extract additional fields from OCR text that are not in MRZ
    const lines = ocrText.split('\n').map(line => line.trim());
    
    let placeOfBirth = '';
    let placeOfIssue = '';
    let dateOfIssue = '';
    
    // Look for place of birth
    for (const line of lines) {
      if (line.toLowerCase().includes('place of birth') || line.toLowerCase().includes('birth')) {
        const nextLineIndex = lines.indexOf(line) + 1;
        if (nextLineIndex < lines.length) {
          const candidate = lines[nextLineIndex];
          if (candidate && candidate.length > 2 && !candidate.includes('/') && !candidate.includes('<')) {
            placeOfBirth = candidate;
          }
        }
      }
    }
    
    // Look for place of issue
    for (const line of lines) {
      if (line.toLowerCase().includes('place of issue') || line.toLowerCase().includes('issue')) {
        const nextLineIndex = lines.indexOf(line) + 1;
        if (nextLineIndex < lines.length) {
          const candidate = lines[nextLineIndex];
          if (candidate && candidate.length > 2 && !candidate.includes('/') && !candidate.includes('<')) {
            placeOfIssue = candidate;
          }
        }
      }
    }
    
    // Look for date of issue
    const datePattern = /\d{2}\/\d{2}\/\d{4}/;
    for (const line of lines) {
      if (line.toLowerCase().includes('date of issue') || line.toLowerCase().includes('issue')) {
        const nextLineIndex = lines.indexOf(line) + 1;
        if (nextLineIndex < lines.length) {
          const candidate = lines[nextLineIndex];
          if (datePattern.test(candidate)) {
            dateOfIssue = candidate;
          }
        }
        // Also check same line
        const match = line.match(datePattern);
        if (match) {
          dateOfIssue = match[0];
        }
      }
    }
    
    return {
      ...mrzData,
      placeOfBirth: placeOfBirth || undefined,
      placeOfIssue: placeOfIssue || undefined,
      dateOfIssue: dateOfIssue || undefined
    };
  }
}
