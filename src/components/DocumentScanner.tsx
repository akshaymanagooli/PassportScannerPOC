import React, { useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  Linking,
  SafeAreaView,
  StatusBar,
  Dimensions,
} from 'react-native';
import {
  Camera,
  useCameraDevice,
  useCameraPermission,
  PhotoFile,
} from 'react-native-vision-camera';
import { PhotoRecognizer } from 'react-native-vision-camera-text-recognition';
import ImagePicker from 'react-native-image-crop-picker';
import { ParsedMRZData } from '../types';
import { MRZParser } from '../utils/mrzParser';

interface DocumentScannerProps {}

const DocumentScanner: React.FC<DocumentScannerProps> = () => {
  const [scannedText, setScannedText] = useState<string>('');
  const [isActive, setIsActive] = useState<boolean>(false);
  const [processedData, setProcessedData] = useState<ParsedMRZData | null>(null);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  
  const device = useCameraDevice('back');
  const { hasPermission, requestPermission } = useCameraPermission();
  const cameraRef = useRef<Camera>(null);
  const scrollViewRef = useRef<ScrollView>(null);

  // Get screen dimensions for crop calculations
  const screenWidth = Dimensions.get('window').width;
  const screenHeight = Dimensions.get('window').height;
  
  // Scanning frame dimensions (should match the green frame in UI)
  const FRAME_WIDTH = 300;
  const FRAME_HEIGHT = 200;
  const CAMERA_CONTAINER_MARGIN = 20;



  const requestCameraPermission = async (): Promise<void> => {
    console.log('Requesting camera permission...');
    const permission = await requestPermission();
    console.log('Permission result:', permission);
    if (!permission) {
      Alert.alert(
        'Camera Permission Required',
        'Please enable camera permission to scan documents',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Open Settings', onPress: () => Linking.openSettings() }
        ]
      );
    } else {
      setIsActive(true);
    }
  };

  const cropImageToScanningFrame = useCallback(async (imagePath: string): Promise<string> => {
    try {
      // Calculate the camera container dimensions
      const cameraContainerWidth = screenWidth - (CAMERA_CONTAINER_MARGIN * 2);
      const cameraContainerHeight = screenHeight * 0.6; // Approximate camera container height
      
      // Calculate crop area relative to the full image
      // Center the scanning frame in the camera view
      const frameX = (cameraContainerWidth - FRAME_WIDTH) / 2;
      const frameY = (cameraContainerHeight - FRAME_HEIGHT) / 2;
      
      // Calculate crop area with more generous margins
      // Make crop area larger to ensure we don't miss text
      const cropMargin = 50; // Add margin around the frame
      const cropX = Math.max(0, frameX - cropMargin);
      const cropY = Math.max(0, frameY - cropMargin);
      const cropWidth = FRAME_WIDTH + (cropMargin * 2);
      const cropHeight = FRAME_HEIGHT + (cropMargin * 2);

      console.log('Cropping image with dimensions:', {
        x: cropX,
        y: cropY,
        width: cropWidth,
        height: cropHeight
      });

      const croppedImage = await ImagePicker.openCropper({
        path: imagePath,
        mediaType: 'photo',
        width: cropWidth,
        height: cropHeight,
        freeStyleCropEnabled: true,
      });

      return croppedImage.path;
    } catch (error) {
      console.error('Error cropping image:', error);
      // If cropping fails, return original image
      return imagePath;
    }
  }, [screenWidth, screenHeight]);

  const scrollToResults = useCallback((): void => {
    // Small delay to ensure the results are rendered before scrolling
    setTimeout(() => {
      // Scroll to approximately where the results section starts
      // Header (~100px) + Camera container (400px) + Controls (~200px) = ~700px
      scrollViewRef.current?.scrollTo({ y: 700, animated: true });
    }, 500);
  }, []);

  const capturePhoto = useCallback(async (): Promise<void> => {
    if (!cameraRef.current || isProcessing) return;
    
    try {
      setIsProcessing(true);
      console.log('Taking photo...');
      
      const photo: PhotoFile = await cameraRef.current.takePhoto();
      console.log('Photo taken:', photo.path);
      
      // First try text recognition on original image
      console.log('Processing original image for text recognition...');
      let textData = await PhotoRecognizer({
        uri: photo.path,
        orientation: 'portrait'
      });
      
      console.log('Original image text recognition result:', textData);
      
      // Check if original image already has good MRZ data
      const hasGoodMRZInOriginal = textData && textData.resultText && 
        (textData.resultText.includes('P<') || textData.resultText.includes('<<'));
      
      // Only try cropping if we don't already have good MRZ data
      if (textData && textData.resultText && textData.resultText.trim().length > 10 && !hasGoodMRZInOriginal) {
        console.log('Text found in original image but no clear MRZ, trying cropping...');
        
        try {
          // Crop the image to the scanning frame area
          console.log('Cropping image to scanning frame...');
          const croppedImagePath = await cropImageToScanningFrame(photo.path);
          console.log('Image cropped to:', croppedImagePath);
          
          // Process the cropped photo for text recognition
          console.log('Processing cropped image for text recognition...');
          const croppedTextData = await PhotoRecognizer({
            uri: croppedImagePath,
            orientation: 'portrait'
          });
          
          console.log('Cropped image text recognition result:', croppedTextData);
          
          // Use cropped result if it has more MRZ-like content
          const croppedHasMRZ = croppedTextData && croppedTextData.resultText && 
            (croppedTextData.resultText.includes('P<') || croppedTextData.resultText.includes('<<'));
          
          if (croppedHasMRZ || (croppedTextData && croppedTextData.resultText && croppedTextData.resultText.trim().length > 20)) {
            textData = croppedTextData;
            console.log('Using cropped image text recognition result');
          } else {
            console.log('Cropped image had poor text recognition, using original');
          }
        } catch (cropError) {
          console.error('Cropping failed, using original image:', cropError);
          // Continue with original image text data
        }
      } else if (hasGoodMRZInOriginal) {
        console.log('Original image already has good MRZ data, skipping cropping');
      }
      
      if (textData && textData.resultText) {
        console.log('Final text recognized:', textData.resultText);
        setScannedText(textData.resultText);
        
        // Extract MRZ lines more intelligently
        const allLines = textData.resultText.split('\n').map(line => line.trim());
        
        // Look for MRZ patterns in the text
        const mrzCandidates = [];
        
        // Find lines that look like MRZ (contain < characters and are mostly uppercase)
        for (const line of allLines) {
          // MRZ lines typically have < characters and are 44 characters long
          if (line.includes('<') && line.length >= 30 && /[A-Z0-9<]/.test(line)) {
            // Clean up the line - remove spaces, special chars, ensure uppercase
            let cleanLine = line.replace(/\s/g, '').toUpperCase();
            // Replace common OCR mistakes and special characters
            cleanLine = cleanLine.replace(/[«»]/g, '<').replace(/[^A-Z0-9<]/g, '<');
            if (cleanLine.length >= 30) {
              mrzCandidates.push(cleanLine);
            }
          }
        }
        
        // Also check if we have the passport format with P< at the beginning
        const passportMRZLines = [];
        let foundPassportStart = false;
        
        for (const line of allLines) {
          let cleanLine = line.replace(/\s/g, '').toUpperCase();
          // Clean special characters that might be OCR errors
          cleanLine = cleanLine.replace(/[«»]/g, '<').replace(/[^A-Z0-9<]/g, '<');
          
          if (cleanLine.startsWith('P<') || foundPassportStart) {
            if (cleanLine.length >= 30) {
              passportMRZLines.push(cleanLine);
              foundPassportStart = true;
              if (passportMRZLines.length >= 2) break; // We have both lines
            }
          }
        }
        
        // Use passport MRZ lines if found, otherwise use general candidates
        const mrzLines = passportMRZLines.length >= 2 ? passportMRZLines : mrzCandidates;
        
        console.log('All text lines:', allLines);
        console.log('MRZ candidates found:', mrzCandidates);
        console.log('Passport MRZ lines found:', passportMRZLines);
        console.log('Final MRZ lines to process:', mrzLines);
        
        if (mrzLines.length >= 2) {
          console.log('Attempting to parse MRZ lines:', mrzLines);
          let parsedData = MRZParser.parsePassportMRZ(mrzLines);
          console.log('MRZ parsing result:', parsedData);
          
          if (parsedData) {
            // Extract additional data from OCR text
            parsedData = MRZParser.extractAdditionalData(textData.resultText, parsedData);
            console.log('Enhanced parsing result with additional data:', parsedData);
            
            setProcessedData(parsedData);
            scrollToResults();
            Alert.alert('Success! 🎉', 
              `Document scanned and parsed successfully!\n\n` +
              `Name: ${parsedData.surname} ${parsedData.givenName}\n` +
              `Country: ${parsedData.countryCode}\n` +
              `Document #: ${parsedData.documentNumber}\n` +
              `Valid: ${parsedData.isValid ? 'Yes' : 'No'}`
            );
          } else {
            scrollToResults();
            Alert.alert('Parsing Error', 
              `Could not parse the MRZ data properly.\n\n` +
              `Lines found:\n${mrzLines.join('\n')}\n\n` +
              `This might be due to OCR errors or invalid passport format.`
            );
          }
        } else {
          scrollToResults();
          Alert.alert('MRZ Not Found', 
            `Text detected, but no valid passport MRZ found.\n\n` +
            `Found ${mrzLines.length} potential MRZ lines (need 2).\n\n` +
            `Try:\n• Better lighting\n• Clearer positioning\n• Ensure MRZ (bottom 2 lines) is visible`
          );
        }
      } else {
        Alert.alert('No Text', 'No text was detected in the image. Please try again with better lighting and positioning.');
      }
      
    } catch (error) {
      console.error('Error capturing photo:', error);
      const errorMessage = error instanceof Error ? error.message : String(error);
      Alert.alert('Error', `Failed to capture or process photo: ${errorMessage}`);
    } finally {
      setIsProcessing(false);
    }
  }, [isProcessing, cropImageToScanningFrame, scrollToResults]);

  const toggleCamera = useCallback((): void => {
    setIsActive(prev => !prev);
    if (isActive) {
      // Clear results when stopping camera
      setScannedText('');
      setProcessedData(null);
    }
  }, [isActive]);

  const clearResults = useCallback((): void => {
    setScannedText('');
    setProcessedData(null);
  }, []);



  if (!hasPermission) {
    return (
      <SafeAreaView style={styles.container}>
        <Text style={styles.permissionText}>
          Camera permission is required to scan documents
        </Text>
        <TouchableOpacity
          style={styles.button}
          onPress={requestCameraPermission}
        >
          <Text style={styles.buttonText}>Grant Camera Permission</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  if (!device) {
    return (
      <SafeAreaView style={styles.container}>
        <Text style={styles.permissionText}>
          No camera device found on this device
        </Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" />
      <ScrollView 
        ref={scrollViewRef}
        style={styles.scrollContainer}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Text style={styles.headerText}>Document Scanner POC</Text>
          <Text style={styles.subHeaderText}>
            {isActive ? 'Position document and tap capture' : 'Tap start to begin'}
          </Text>
        </View>

        <View style={styles.cameraContainer}>
        {isActive ? (
          <Camera
            ref={cameraRef}
            style={StyleSheet.absoluteFill}
            device={device}
            isActive={isActive}
            photo={true}
          />
        ) : (
          <View style={styles.placeholder}>
            <Text style={styles.placeholderText}>Camera Preview</Text>
          </View>
        )}
        
        {/* Scanning indicator only */}
        {isActive && (
          <View style={styles.scanningIndicator}>
            <View style={[
              styles.scanningDot,
              { backgroundColor: isProcessing ? '#FFA500' : '#00FF00' }
            ]} />
            <Text style={styles.scanningText}>
              {isProcessing ? 'Processing...' : 'Ready to capture'}
            </Text>
          </View>
        )}
      </View>

      <View style={styles.controlsContainer}>
        <TouchableOpacity
          style={[
            styles.button,
            { backgroundColor: isActive ? '#FF4444' : '#4CAF50' }
          ]}
          onPress={toggleCamera}
        >
          <Text style={styles.buttonText}>
            {isActive ? 'Stop Camera' : 'Start Camera'}
          </Text>
        </TouchableOpacity>

        {isActive && (
          <TouchableOpacity
            style={[
              styles.button,
              styles.captureButton,
              { opacity: isProcessing ? 0.5 : 1 }
            ]}
            onPress={capturePhoto}
            disabled={isProcessing}
          >
            <Text style={styles.buttonText}>
              {isProcessing ? 'Processing...' : 'Capture & Scan'}
            </Text>
          </TouchableOpacity>
        )}

        <TouchableOpacity
          style={[styles.button, styles.clearButton]}
          onPress={clearResults}
        >
          <Text style={styles.buttonText}>Clear Results</Text>
        </TouchableOpacity>
      </View>

        {(scannedText || processedData) && (
          <View style={styles.resultsContainer}>
            <Text style={styles.resultsTitle}>Scan Results:</Text>
            
            <View style={styles.parsedDataContainer}>
            <Text style={styles.parsedDataTitle}>Passport Data Fields:</Text>
            
            <Text style={styles.dataItem}>
              <Text style={styles.dataLabel}>1. Type:</Text> {processedData?.documentType === 'P' ? 'Passport' : processedData?.documentType || 'Not detected'}
            </Text>
            
            <Text style={styles.dataItem}>
              <Text style={styles.dataLabel}>2. Code:</Text> {processedData?.countryCode || 'Not detected'}
            </Text>
            
            <Text style={styles.dataItem}>
              <Text style={styles.dataLabel}>3. Nationality:</Text> {processedData?.nationality || 'Not detected'}
            </Text>
            
            <Text style={styles.dataItem}>
              <Text style={styles.dataLabel}>4. Passport No:</Text> {processedData?.documentNumber || 'Not detected'}
            </Text>
            
            <Text style={styles.dataItem}>
              <Text style={styles.dataLabel}>5. Surname:</Text> {processedData?.surname || 'Not detected'}
            </Text>
            
            <Text style={styles.dataItem}>
              <Text style={styles.dataLabel}>6. Given Name:</Text> {processedData?.givenName || 'Not detected'}
            </Text>
            
            <Text style={styles.dataItem}>
              <Text style={styles.dataLabel}>7. Date of Birth:</Text> {processedData?.dateOfBirth ? MRZParser.formatDate(processedData.dateOfBirth) : 'Not detected'}
            </Text>
            
            <Text style={styles.dataItem}>
              <Text style={styles.dataLabel}>8. Sex:</Text> {processedData?.sex || 'Not detected'}
            </Text>
            
            <Text style={styles.dataItem}>
              <Text style={styles.dataLabel}>9. Place of Birth:</Text> {processedData?.placeOfBirth || 'Not detected'}
            </Text>
            
            <Text style={styles.dataItem}>
              <Text style={styles.dataLabel}>10. Place of Issue:</Text> {processedData?.placeOfIssue || 'Not detected'}
            </Text>
            
            <Text style={styles.dataItem}>
              <Text style={styles.dataLabel}>11. Date of Issue:</Text> {processedData?.dateOfIssue || 'Not detected'}
            </Text>
            
            <Text style={styles.dataItem}>
              <Text style={styles.dataLabel}>12. Date of Expiry:</Text> {processedData?.expirationDate ? MRZParser.formatDate(processedData.expirationDate) : 'Not detected'}
            </Text>
            
            {processedData && (
              <Text style={[styles.dataItem, { marginTop: 10 }]}>
                <Text style={styles.dataLabel}>Validation:</Text> {processedData.isValid ? '✅ Valid' : '❌ Invalid'}
              </Text>
            )}
          </View>

            <View style={styles.rawTextContainer}>
              <Text style={styles.rawTextTitle}>Raw Recognized Text:</Text>
              <Text style={styles.rawTextContent}>{scannedText}</Text>
            </View>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000',
  },
  header: {
    padding: 20,
    alignItems: 'center',
  },
  headerText: {
    color: '#FFF',
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 5,
  },
  subHeaderText: {
    color: '#CCC',
    fontSize: 16,
    textAlign: 'center',
  },
  cameraContainer: {
    height: 400,
    margin: 20,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#333',
  },
  placeholder: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  placeholderText: {
    color: '#FFF',
    fontSize: 16,
  },

  scanningIndicator: {
    position: 'absolute',
    bottom: 50,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.7)',
    paddingHorizontal: 15,
    paddingVertical: 8,
    borderRadius: 20,
    marginHorizontal: 50,
  },
  scanningDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 8,
  },
  scanningText: {
    color: '#FFF',
    fontSize: 14,
    fontWeight: '500',
  },
  controlsContainer: {
    padding: 20,
    gap: 10,
  },
  button: {
    backgroundColor: '#4CAF50',
    padding: 15,
    borderRadius: 8,
    alignItems: 'center',
  },
  captureButton: {
    backgroundColor: '#2196F3',
  },
  clearButton: {
    backgroundColor: '#666',
  },
  buttonText: {
    color: '#FFF',
    fontSize: 16,
    fontWeight: 'bold',
  },
  permissionText: {
    color: '#FFF',
    fontSize: 18,
    textAlign: 'center',
    margin: 20,
  },
  scrollContainer: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingBottom: 20,
  },
  resultsContainer: {
    backgroundColor: 'rgba(255,255,255,0.1)',
    margin: 20,
    marginTop: 0,
    borderRadius: 10,
    padding: 15,
  },
  resultsTitle: {
    color: '#FFF',
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 10,
  },
  parsedDataContainer: {
    backgroundColor: 'rgba(76, 175, 80, 0.2)',
    padding: 10,
    borderRadius: 5,
    marginBottom: 10,
  },
  parsedDataTitle: {
    color: '#4CAF50',
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 5,
  },
  dataItem: {
    color: '#FFF',
    fontSize: 14,
    marginBottom: 3,
  },
  dataLabel: {
    color: '#4CAF50',
    fontSize: 14,
    fontWeight: 'bold',
  },
  rawTextContainer: {
    backgroundColor: 'rgba(255,255,255,0.1)',
    padding: 10,
    borderRadius: 5,
  },
  rawTextTitle: {
    color: '#FFF',
    fontSize: 14,
    fontWeight: 'bold',
    marginBottom: 5,
  },
  rawTextContent: {
    color: '#CCC',
    fontSize: 12,
    lineHeight: 16,
  },
});

export default DocumentScanner;